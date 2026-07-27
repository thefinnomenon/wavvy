import { spawn } from "node:child_process";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type { Prisma, Submission } from "@prisma/client";

import { requirePrisma } from "@/lib/db/prisma";
import { isR2Configured } from "@/lib/env/server";
import { localDataDir } from "@/lib/local-data-dir";
import { normalizeSearch } from "@/lib/normalize-search";
import { mediaStorage } from "@/lib/storage/media-storage";
import {
  processingSourceKey,
  tempPreviewSourceKey,
} from "@/lib/storage/r2-keys";
import { slugify } from "@/lib/validation/slug";
import { downloadSourceMedia } from "@/server/importers/media-downloader";
import {
  implementedProcessingSteps,
  processingJobType,
} from "@/server/jobs/pipeline";

type WorkerOptions = {
  submissionId?: string;
  sourcePreviewId?: string;
  next: boolean;
  loop: boolean;
};

type WorkerContext = {
  submission: Submission;
  workDir: string;
  sourcePath: string;
  sourceObjectKey: string;
  trimmedPath: string;
  audioPath: string;
  videoPath: string;
  thumbnailPath: string;
  outputs: {
    sourceKey?: string;
    audioKey?: string;
    videoKey?: string;
    thumbnailKey?: string;
  };
};

type ProcessingStepType = (typeof implementedProcessingSteps)[number];

export async function runWorkerCli(args: string[]) {
  const options = parseArgs(args);

  if (
    !options.submissionId &&
    !options.sourcePreviewId &&
    !options.next &&
    !options.loop
  ) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  if (options.sourcePreviewId) {
    await processSourcePreview(options.sourcePreviewId);
    return;
  }

  let isWaiting = false;

  do {
    const submissionId = options.submissionId ?? (await findNextSubmissionId());

    if (!submissionId) {
      if (!options.loop) {
        console.log("No queued submissions found.");
        return;
      }

      if (!isWaiting) {
        console.log("No queued submissions found. Waiting for new work...");
        isWaiting = true;
      }

      await sleep(2000);
      continue;
    }

    isWaiting = false;
    await processSubmission(submissionId);

    if (!options.loop) {
      return;
    }

    await sleep(2000);
  } while (options.loop);
}

export async function processSourcePreview(sourcePreviewId: string) {
  if (!isR2Configured()) {
    throw new Error("R2 is required to store source previews.");
  }

  const prisma = requirePrisma();
  const preview = await prisma.sourcePreview.findUnique({
    where: { id: sourcePreviewId },
  });

  if (!preview) {
    throw new Error(`Source preview ${sourcePreviewId} was not found.`);
  }

  if (preview.status === "READY" && preview.objectKey) {
    console.log(`Source preview ${preview.id} is already ready.`);
    return;
  }

  console.log(`Processing source preview ${preview.id}`);
  await prisma.sourcePreview.update({
    where: { id: preview.id },
    data: {
      status: "PROCESSING",
      errorCode: null,
      errorMessage: null,
    },
  });

  try {
    const downloaded = await downloadSourceMedia({
      submissionId: `preview-${preview.id}`,
      url: preview.canonicalUrl,
    });
    const inspection = jsonObject(await ffprobe(downloaded.absolutePath));
    const durationSeconds = mediaDurationSeconds(inspection);
    const objectKey = tempPreviewSourceKey(preview.id, downloaded.filename);

    await mediaStorage.putObject({
      key: objectKey,
      body: await readFile(downloaded.absolutePath),
      contentType:
        downloaded.contentType ?? contentTypeForFilename(downloaded.filename),
    });

    await prisma.sourcePreview.update({
      where: { id: preview.id },
      data: {
        status: "READY",
        objectKey,
        filename: downloaded.filename,
        title: downloaded.title ?? null,
        contentType:
          downloaded.contentType ?? contentTypeForFilename(downloaded.filename),
        sizeBytes: downloaded.sizeBytes,
        durationSeconds,
        metadata: {
          ...jsonObject(preview.metadata),
          downloader: downloaded.downloader,
          inspection,
          storedAt: new Date().toISOString(),
        },
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Source preview failed.";

    await prisma.sourcePreview.update({
      where: { id: preview.id },
      data: {
        status: "FAILED",
        errorCode: "SOURCE_PREVIEW_FAILED",
        errorMessage: message,
      },
    });
    throw error;
  }
}

export async function processSubmission(submissionId: string) {
  const prisma = requirePrisma();
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
  });

  if (!submission) {
    throw new Error(`Submission ${submissionId} was not found.`);
  }

  console.log(`Processing submission ${submission.id}`);
  await prisma.submission.update({
    where: { id: submission.id },
    data: {
      status: "PROCESSING",
      errorCode: null,
      errorMessage: null,
    },
  });

  const context = await createWorkerContext(submission);
  const job = await ensureSubmissionProcessingJob(submission);

  try {
    await prisma.processingJob.update({
      where: { id: job.id },
      data: {
        status: "RUNNING",
        attemptCount: {
          increment: 1,
        },
        startedAt: new Date(),
        errorMessage: null,
        output: initialJobOutput(),
      },
    });

    for (const stage of implementedProcessingSteps) {
      await runStage(context, stage, job.id);
    }

    const wavv = await upsertReviewWavv(context);
    await prisma.submission.update({
      where: { id: submission.id },
      data: {
        status: "PUBLISHED",
        inspectionResult: {
          ...jsonObject(submission.inspectionResult),
          processedAt: new Date().toISOString(),
          sourceObjectKey: context.sourceObjectKey,
          outputs: context.outputs,
          wavvId: wavv.id,
        },
      },
    });
    const finalOutput = await readJobOutput(job.id);
    await prisma.processingJob.update({
      where: { id: job.id },
      data: {
        status: "SUCCEEDED",
        completedAt: new Date(),
        wavvId: wavv.id,
        output: {
          ...finalOutput,
          completedAt: new Date().toISOString(),
          wavvId: wavv.id,
          outputs: context.outputs,
        },
      },
    });
    console.log(
      `Submission ${submission.id} was published as Wavv ${wavv.slug}.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Submission processing failed.";

    await prisma.submission.update({
      where: { id: submission.id },
      data: {
        status: "PROCESSING_FAILED",
        errorCode: "WORKER_FAILED",
        errorMessage: message,
      },
    });
    await failRunningJob(submission.id, message);
    throw error;
  }
}

async function runStage(
  context: WorkerContext,
  type: ProcessingStepType,
  jobId: string,
) {
  console.log(`Running ${type}`);
  await updateJobStep(jobId, type, "RUNNING");

  try {
    const output = await runStageOperation(context, type);
    await updateJobStep(jobId, type, "SUCCEEDED", output);
  } catch (error) {
    const message = error instanceof Error ? error.message : `${type} failed.`;
    await updateJobStep(jobId, type, "FAILED", { errorMessage: message });
    throw error;
  }
}

async function runStageOperation(
  context: WorkerContext,
  type: ProcessingStepType,
): Promise<Prisma.InputJsonValue> {
  switch (type) {
    case "ACQUIRE_SOURCE":
      await acquireSource(context);
      return {
        sourcePath: context.sourcePath,
        sourceObjectKey: context.sourceObjectKey,
      };
    case "VALIDATE_SOURCE": {
      const stats = await stat(context.sourcePath);
      return {
        sizeBytes: stats.size,
      };
    }
    case "INSPECT_MEDIA":
      return await ffprobe(context.sourcePath);
    case "TRIM_MEDIA":
      await trimMedia(context);
      return {
        trimmedPath: context.trimmedPath,
      };
    case "ENCODE_AUDIO":
      await encodeAudio(context);
      context.outputs.audioKey = await storeOutput({
        submissionId: context.submission.id,
        localPath: context.audioPath,
        filename: "audio.mp3",
        contentType: "audio/mpeg",
      });
      return {
        audioPath: context.audioPath,
        audioKey: context.outputs.audioKey,
      };
    case "ENCODE_VIDEO":
      await ensureFile(context.thumbnailPath, "thumbnail");
      await encodeVideo(context);
      context.outputs.videoKey = await storeOutput({
        submissionId: context.submission.id,
        localPath: context.videoPath,
        filename: "video.mp4",
        contentType: "video/mp4",
      });
      return {
        videoPath: context.videoPath,
        videoKey: context.outputs.videoKey,
      };
    case "GENERATE_THUMBNAILS":
      await generateThumbnail(context);
      context.outputs.thumbnailKey = await storeOutput({
        submissionId: context.submission.id,
        localPath: context.thumbnailPath,
        filename: "thumbnail.jpg",
        contentType: "image/jpeg",
      });
      return {
        thumbnailPath: context.thumbnailPath,
        thumbnailKey: context.outputs.thumbnailKey,
      };
    default:
      return {
        skipped: true,
      };
  }
}

async function createWorkerContext(
  submission: Submission,
): Promise<WorkerContext> {
  const workDir = localDataDir("worker", submission.id);

  await mkdir(workDir, { recursive: true });

  return {
    submission,
    workDir,
    sourcePath: path.join(workDir, "source"),
    sourceObjectKey: submission.originalObjectKey ?? "",
    trimmedPath: path.join(workDir, "trimmed-source.mp4"),
    audioPath: path.join(workDir, "audio.mp3"),
    videoPath: path.join(workDir, "video.mp4"),
    thumbnailPath: path.join(workDir, "thumbnail.jpg"),
    outputs: {},
  };
}

async function acquireSource(context: WorkerContext) {
  if (!context.sourceObjectKey && context.submission.sourcePreviewId) {
    const preview = await requirePrisma().sourcePreview.findUnique({
      where: { id: context.submission.sourcePreviewId },
    });

    if (!preview?.objectKey || preview.status !== "READY") {
      throw new Error("Source preview is not ready.");
    }

    context.sourceObjectKey = preview.objectKey;
    await requirePrisma().submission.update({
      where: { id: context.submission.id },
      data: {
        originalObjectKey: preview.objectKey,
      },
    });
  }

  if (!context.sourceObjectKey && context.submission.sourceUrl) {
    const downloaded = await downloadSourceMedia({
      submissionId: context.submission.id,
      url: context.submission.sourceUrl,
    });

    context.sourceObjectKey = downloaded.objectKey;
    context.sourcePath = downloaded.absolutePath;
    await requirePrisma().submission.update({
      where: { id: context.submission.id },
      data: {
        originalObjectKey: downloaded.objectKey,
      },
    });
    return;
  }

  if (!context.sourceObjectKey) {
    throw new Error("Submission has no source URL or original object key.");
  }

  if (context.sourceObjectKey.startsWith("local/")) {
    context.sourcePath = localDataDir(context.sourceObjectKey.slice("local/".length));
    await access(context.sourcePath);
    return;
  }

  if (!isR2Configured()) {
    throw new Error("R2 is required to read non-local source objects.");
  }

  const response = await fetch(
    await mediaStorage.getPrivateUrl(context.sourceObjectKey),
  );

  if (!response.ok) {
    throw new Error(
      `Could not download source from R2: HTTP ${response.status}.`,
    );
  }

  context.sourcePath = path.join(
    context.workDir,
    path.basename(context.sourceObjectKey),
  );
  await writeFile(
    context.sourcePath,
    Buffer.from(await response.arrayBuffer()),
  );
}

async function trimMedia(context: WorkerContext) {
  const args = ["-y"];

  if (context.submission.startSeconds !== null) {
    args.push("-ss", String(context.submission.startSeconds));
  }

  args.push("-i", context.sourcePath);

  if (
    context.submission.startSeconds !== null &&
    context.submission.endSeconds !== null &&
    context.submission.endSeconds > context.submission.startSeconds
  ) {
    args.push(
      "-t",
      String(context.submission.endSeconds - context.submission.startSeconds),
    );
  }

  args.push("-c", "copy", context.trimmedPath);

  try {
    await ffmpeg(args);
  } catch {
    const fallbackArgs = ["-y"];

    if (context.submission.startSeconds !== null) {
      fallbackArgs.push("-ss", String(context.submission.startSeconds));
    }

    fallbackArgs.push("-i", context.sourcePath);

    if (
      context.submission.startSeconds !== null &&
      context.submission.endSeconds !== null &&
      context.submission.endSeconds > context.submission.startSeconds
    ) {
      fallbackArgs.push(
        "-t",
        String(context.submission.endSeconds - context.submission.startSeconds),
      );
    }

    fallbackArgs.push("-c:v", "libx264", "-c:a", "aac", context.trimmedPath);
    await ffmpeg(fallbackArgs);
  }
}

async function encodeAudio(context: WorkerContext) {
  await ffmpeg([
    "-y",
    "-i",
    context.trimmedPath,
    "-vn",
    "-codec:a",
    "libmp3lame",
    "-b:a",
    "160k",
    context.audioPath,
  ]);
}

async function encodeVideo(context: WorkerContext) {
  await ffmpeg([
    "-y",
    "-loop",
    "1",
    "-i",
    context.thumbnailPath,
    "-i",
    context.audioPath,
    "-c:v",
    "libx264",
    "-tune",
    "stillimage",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-pix_fmt",
    "yuv420p",
    "-shortest",
    "-movflags",
    "+faststart",
    context.videoPath,
  ]);
}

async function generateThumbnail(context: WorkerContext) {
  const inspection = jsonObject(context.submission.inspectionResult);
  const thumbnailSeconds =
    typeof inspection.thumbnailSeconds === "number"
      ? inspection.thumbnailSeconds
      : (context.submission.startSeconds ?? 0);
  const crop = jsonObject(inspection.thumbnailCrop);
  const cropX = typeof crop.x === "number" ? crop.x : 0.5;
  const cropY = typeof crop.y === "number" ? crop.y : 0.5;
  const dimensions = await getVideoDimensions(context.sourcePath);
  const sourceSize = Math.floor(
    Math.min(dimensions.width, dimensions.height, dimensions.width * 0.42),
  );
  const sourceX = Math.floor(
    clampNumber(
      cropX * dimensions.width - sourceSize / 2,
      0,
      dimensions.width - sourceSize,
    ),
  );
  const sourceY = Math.floor(
    clampNumber(
      cropY * dimensions.height - sourceSize / 2,
      0,
      dimensions.height - sourceSize,
    ),
  );

  await ffmpeg([
    "-y",
    "-ss",
    String(thumbnailSeconds),
    "-i",
    context.sourcePath,
    "-vf",
    `crop=${sourceSize}:${sourceSize}:${sourceX}:${sourceY},scale=720:720`,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    context.thumbnailPath,
  ]);
}

async function storeOutput(input: {
  submissionId: string;
  localPath: string;
  filename: string;
  contentType: string;
}) {
  if (isR2Configured()) {
    const key = processingSourceKey(
      input.submissionId,
      path.extname(input.filename),
    ).replace(
      "/source.",
      `/${path.basename(input.filename, path.extname(input.filename))}.`,
    );

    await mediaStorage.putObject({
      key,
      body: await readFile(input.localPath),
      contentType: input.contentType,
    });

    return key;
  }

  const outputDir = path.join(
    process.cwd(),
    ".local",
    "processed",
    input.submissionId,
  );
  const outputPath = path.join(outputDir, input.filename);

  await mkdir(outputDir, { recursive: true });
  await copyFile(input.localPath, outputPath);

  return `local/processed/${input.submissionId}/${input.filename}`;
}

async function upsertReviewWavv(context: WorkerContext) {
  const prisma = requirePrisma();
  const audioKey = context.outputs.audioKey;

  if (!audioKey) {
    throw new Error("Audio output is required before creating a Wavv.");
  }

  const title = context.submission.submittedTitle?.trim() || "Untitled Wavv";
  const description = context.submission.submittedDescription?.trim() || null;
  const language = context.submission.submittedLanguage?.trim() || "und";
  const category = await prisma.category.upsert({
    where: { slug: "uncategorized" },
    update: {},
    create: {
      slug: "uncategorized",
      name: "Uncategorized",
      description: "Wavvs awaiting categorization.",
    },
  });
  const durationSeconds = getTrimmedDurationSeconds(context.submission);
  const baseSlug = slugify(title) || "wavv";
  const existing = await prisma.wavv.findUnique({
    where: { originalSubmissionId: context.submission.id },
    select: { id: true, slug: true },
  });
  const slug = existing?.slug ?? (await uniqueWavvSlug(baseSlug));

  const wavv = await prisma.wavv.upsert({
    where: { originalSubmissionId: context.submission.id },
    update: {
      title,
      description,
      language,
      categoryId: category.id,
      uploaderId: context.submission.userId,
      sourceUrl: context.submission.sourceUrl,
      sourcePlatform: context.submission.detectedProvider,
      imageKey: context.outputs.thumbnailKey,
      audioKey,
      videoKey: context.outputs.videoKey,
      durationSeconds,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
    create: {
      slug,
      title,
      description,
      language,
      categoryId: category.id,
      uploaderId: context.submission.userId,
      sourceUrl: context.submission.sourceUrl,
      sourcePlatform: context.submission.detectedProvider,
      originalSubmissionId: context.submission.id,
      imageKey: context.outputs.thumbnailKey,
      audioKey,
      videoKey: context.outputs.videoKey,
      durationSeconds,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  await syncWavvTags(wavv.id, context.submission.submittedTags);

  return wavv;
}

async function syncWavvTags(wavvId: string, tags: string[]) {
  const prisma = requirePrisma();

  await prisma.wavvTag.deleteMany({
    where: { wavvId },
  });

  for (const tag of tags) {
    const name = tag.trim().toLowerCase();

    if (!name) {
      continue;
    }

    const normalizedName = normalizeSearch(name);
    const slug = normalizedName.replace(/\s+/g, "-");

    if (!slug) {
      continue;
    }

    const tagRecord = await prisma.tag.upsert({
      where: { slug },
      update: {},
      create: {
        slug,
        name,
        normalizedName,
      },
    });

    await prisma.wavvTag.upsert({
      where: {
        wavvId_tagId: {
          wavvId,
          tagId: tagRecord.id,
        },
      },
      update: {},
      create: {
        wavvId,
        tagId: tagRecord.id,
      },
    });
  }
}

function getTrimmedDurationSeconds(submission: Submission) {
  if (
    submission.startSeconds !== null &&
    submission.endSeconds !== null &&
    submission.endSeconds > submission.startSeconds
  ) {
    return submission.endSeconds - submission.startSeconds;
  }

  const inspection = jsonObject(submission.inspectionResult);
  const duration = Number(jsonObject(inspection.format).duration);

  return Number.isFinite(duration) && duration > 0 ? duration : 1;
}

async function uniqueWavvSlug(baseSlug: string) {
  const prisma = requirePrisma();
  let slug = baseSlug;
  let suffix = 2;

  while (
    await prisma.wavv.findUnique({ where: { slug }, select: { id: true } })
  ) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  return slug;
}

async function ensureSubmissionProcessingJob(submission: Submission) {
  const prisma = requirePrisma();
  const existing = await prisma.processingJob.findFirst({
    where: {
      submissionId: submission.id,
      type: processingJobType,
      status: {
        in: ["QUEUED", "RUNNING"],
      },
    },
    orderBy: {
      createdAt: "asc",
    },
    select: {
      id: true,
      output: true,
    },
  });

  if (existing) {
    return existing;
  }

  return prisma.processingJob.create({
    data: {
      type: processingJobType,
      status: "QUEUED",
      submissionId: submission.id,
      input: {
        submissionId: submission.id,
      },
      output: initialJobOutput(),
    },
    select: {
      id: true,
      output: true,
    },
  });
}

function initialJobOutput(): Prisma.InputJsonObject {
  return {
    steps: Object.fromEntries(
      implementedProcessingSteps.map((stage) => [
        stage,
        {
          status: "QUEUED",
        },
      ]),
    ),
  };
}

async function readJobOutput(jobId: string) {
  const job = await requirePrisma().processingJob.findUnique({
    where: { id: jobId },
    select: { output: true },
  });

  return jsonObject(job?.output ?? null);
}

async function updateJobStep(
  jobId: string,
  type: ProcessingStepType,
  status: "RUNNING" | "SUCCEEDED" | "FAILED",
  output?: Prisma.InputJsonValue,
) {
  const current = await readJobOutput(jobId);
  const steps = jsonObject(current.steps as Prisma.JsonValue);
  const previous = jsonObject(steps[type] as Prisma.JsonValue);

  await requirePrisma().processingJob.update({
    where: { id: jobId },
    data: {
      output: {
        ...current,
        steps: {
          ...steps,
          [type]: {
            ...previous,
            status,
            updatedAt: new Date().toISOString(),
            ...(output === undefined ? {} : { output }),
          },
        },
      },
    },
  });
}

async function findNextSubmissionId() {
  const prisma = requirePrisma();
  const job = await prisma.processingJob.findFirst({
    where: {
      type: processingJobType,
      status: "QUEUED",
      submissionId: {
        not: null,
      },
      submission: {
        status: "PROCESSING",
      },
    },
    orderBy: {
      createdAt: "asc",
    },
    select: {
      submissionId: true,
    },
  });

  return job?.submissionId ?? null;
}

async function failRunningJob(submissionId: string, message: string) {
  await requirePrisma().processingJob.updateMany({
    where: {
      submissionId,
      type: processingJobType,
      status: "RUNNING",
    },
    data: {
      status: "FAILED",
      completedAt: new Date(),
      errorMessage: message,
    },
  });
}

async function ffprobe(filePath: string) {
  const binary = await findBinary("FFPROBE_PATH", [
    "ffprobe",
    "/opt/homebrew/bin/ffprobe",
    "/usr/local/bin/ffprobe",
    "/usr/bin/ffprobe",
  ]);
  const result = await runCommand(binary, [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);

  return JSON.parse(result.stdout) as Prisma.InputJsonValue;
}

async function getVideoDimensions(filePath: string) {
  const result = jsonObject(await ffprobe(filePath));
  const streams = Array.isArray(result.streams) ? result.streams : [];
  const videoStream = streams
    .map((stream) => jsonObject(stream as Prisma.JsonValue))
    .find((stream) => stream.codec_type === "video");
  const width = Number(videoStream?.width);
  const height = Number(videoStream?.height);

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error("Could not inspect source video dimensions.");
  }

  return {
    width,
    height,
  };
}

async function ffmpeg(args: string[]) {
  const binary = await findBinary("FFMPEG_PATH", [
    "ffmpeg",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
  ]);

  await runCommand(binary, args);
}

async function ensureFile(filePath: string, label: string) {
  try {
    await access(filePath);
  } catch {
    throw new Error(`Missing ${label} output at ${filePath}.`);
  }
}

async function findBinary(envName: string, candidates: string[]) {
  const configured = process.env[envName];

  for (const candidate of [configured, ...candidates].filter(
    (value): value is string => Boolean(value),
  )) {
    if (!candidate.includes("/")) {
      return candidate;
    }

    try {
      await access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }

  throw new Error(`${envName} binary was not found.`);
}

function runCommand(binary: string, args: string[]) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(binary, args, {
      env: process.env,
    });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      reject(error);
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(
        new Error(
          `${path.basename(binary)} failed: ${
            stderr
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
              .slice(-6)
              .join(" ") || `exit ${code}`
          }`,
        ),
      );
    });
  });
}

function parseArgs(args: string[]): WorkerOptions {
  const options: WorkerOptions = {
    next: false,
    loop: false,
  };

  for (const arg of args) {
    if (arg === "--next") {
      options.next = true;
      continue;
    }

    if (arg === "--loop") {
      options.loop = true;
      options.next = true;
      continue;
    }

    if (arg.startsWith("--submission-id=")) {
      options.submissionId = arg.slice("--submission-id=".length);
      continue;
    }

    if (arg.startsWith("--source-preview-id=")) {
      options.sourcePreviewId = arg.slice("--source-preview-id=".length);
      continue;
    }
  }

  return options;
}

function printUsage() {
  console.log(`
Usage:
  npm run worker -- --submission-id=<id>
  npm run worker -- --source-preview-id=<id>
  npm run worker -- --next
  npm run worker -- --loop
`);
}

function mediaDurationSeconds(inspection: Prisma.JsonObject) {
  const format = jsonObject(inspection.format as Prisma.JsonValue);
  const duration = Number(format.duration);

  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

function contentTypeForFilename(filename: string) {
  const lower = filename.toLowerCase();

  if (lower.endsWith(".mp3")) {
    return "audio/mpeg";
  }

  if (lower.endsWith(".m4a") || lower.endsWith(".aac")) {
    return "audio/mp4";
  }

  if (lower.endsWith(".webm")) {
    return "video/webm";
  }

  if (lower.endsWith(".mov")) {
    return "video/quicktime";
  }

  if (lower.endsWith(".mp4")) {
    return "video/mp4";
  }

  return "application/octet-stream";
}

function jsonObject(value: unknown): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Prisma.JsonObject)
    : {};
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
