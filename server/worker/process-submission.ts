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

import {
  inferMajorAudioTags,
  titleFromTranscript,
} from "@/lib/ai/audio-backfill";
import { isSemanticTranscriptEligible } from "@/lib/ai/semantic-index";
import {
  defaultTranscriptionModel,
  transcribeAudio,
} from "@/lib/ai/transcription";
import {
  clearSemanticEnrichment,
  generateSemanticEnrichment,
  persistSemanticEnrichment,
  type SemanticEnrichment,
} from "@/lib/ai/wavv-enrichment";
import { requirePrisma } from "@/lib/db/prisma";
import { isR2Configured } from "@/lib/env/server";
import { localDataDir } from "@/lib/local-data-dir";
import {
  LEGACY_COVER_CROP_SIZE_RATIO,
  thumbnailCropRect,
} from "@/lib/media/thumbnail-crop";
import { mediaStorage } from "@/lib/storage/media-storage";
import { replaceWavvTags } from "@/server/services/wavv-tags";
import { processingSourceKey } from "@/lib/storage/r2-keys";
import { slugify } from "@/lib/validation/slug";
import { downloadSourceMedia } from "@/server/importers/media-downloader";
import {
  implementedProcessingSteps,
  processingJobType,
} from "@/server/jobs/pipeline";

type WorkerOptions = {
  submissionId?: string;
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
  enrichment: {
    transcript?: string;
    title?: string;
    inferredTags: string[];
    semantic?: SemanticEnrichment | null;
  };
};

type ProcessingStepType = (typeof implementedProcessingSteps)[number];

export async function runWorkerCli(args: string[]) {
  const options = parseArgs(args);

  if (!options.submissionId && !options.next && !options.loop) {
    printUsage();
    process.exitCode = 1;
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

export async function processSubmission(submissionId: string) {
  const prisma = requirePrisma();
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
  });

  if (!submission) {
    throw new Error(`Submission ${submissionId} was not found.`);
  }

  console.log(`Processing submission ${submission.id}`);
  const context = await createWorkerContext(submission);
  const job = await ensureSubmissionProcessingJob(submission);
  const claimed = await prisma.processingJob.updateMany({
    where: {
      id: job.id,
      status: "QUEUED",
    },
    data: {
      status: "RUNNING",
      attemptCount: {
        increment: 1,
      },
      startedAt: new Date(),
      errorMessage: null,
    },
  });

  if (claimed.count !== 1) {
    console.log(
      `Submission ${submission.id} is already being handled by another worker.`,
    );
    return;
  }

  try {
    for (let index = 0; index < implementedProcessingSteps.length; index += 1) {
      const stage = implementedProcessingSteps[index];
      const nextStage = implementedProcessingSteps[index + 1];

      if (stage === "ENCODE_AUDIO" && nextStage === "GENERATE_THUMBNAILS") {
        await Promise.all([
          runStage(context, stage),
          runStage(context, nextStage),
        ]);
        index += 1;
        continue;
      }

      await runStage(context, stage);
    }

    const wavv = await completeSubmission(context, job.id);
    console.log(
      `Submission ${submission.id} was published as Wavv ${wavv.slug}.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Submission processing failed.";

    await failSubmissionProcessing(submission.id, job.id, message);
    throw error;
  }
}

async function runStage(context: WorkerContext, type: ProcessingStepType) {
  console.log(`Running ${type} for submission ${context.submission.id}`);

  try {
    await runStageOperation(context, type);
    console.log(`Completed ${type} for submission ${context.submission.id}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : `${type} failed.`;
    console.error(
      `Failed ${type} for submission ${context.submission.id}: ${message}`,
    );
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
    case "TRANSCRIBE": {
      await ensureFile(context.audioPath, "audio");
      const transcript = await transcribeAudio({
        apiKey: requireOpenAiApiKey(),
        bytes: new Uint8Array(await readFile(context.audioPath)),
        fileName: path.basename(context.audioPath),
        contentType: "audio/mpeg",
        title: context.submission.submittedTitle ?? undefined,
        model: process.env.TRANSCRIPTION_MODEL,
      });

      context.enrichment.transcript = transcript;

      return {
        transcript,
        model:
          process.env.TRANSCRIPTION_MODEL?.trim() || defaultTranscriptionModel,
      };
    }
    case "GENERATE_METADATA": {
      const transcript = context.enrichment.transcript;

      if (!transcript) {
        throw new Error("A transcript is required before generating metadata.");
      }

      const title =
        context.submission.submittedTitle?.trim() ||
        titleFromTranscript(transcript) ||
        "Untitled Wavv";
      const inferredTags = inferMajorAudioTags({
        title,
        transcript,
      });
      const currentTags = [
        ...new Set([...context.submission.submittedTags, ...inferredTags]),
      ];

      context.enrichment.title = title;
      context.enrichment.inferredTags = inferredTags;

      if (!isSemanticTranscriptEligible(transcript)) {
        context.enrichment.semantic = null;
        return {
          skipped: true,
          reason: "no_speech",
          inferredTags,
        };
      }

      const semantic = await generateSemanticEnrichment({
        apiKey: requireOpenAiApiKey(),
        title,
        transcript,
        currentTags,
        sourceName: context.submission.detectedProvider,
        metadataModel: process.env.AI_MODEL,
        embeddingModel: process.env.EMBEDDING_MODEL,
      });

      context.enrichment.semantic = semantic;

      return {
        summary: semantic.metadata.summary,
        language: semantic.metadata.language,
        tags: semantic.metadata.tags,
        emotions: semantic.metadata.emotions,
        intents: semantic.metadata.intents,
        searchAliases: semantic.metadata.searchAliases,
        situations: semantic.metadata.situations,
        metadataModel: semantic.metadataModel,
        embeddingModel: semantic.embeddingModel,
        embeddingDimensions: semantic.embeddingDimensions,
      };
    }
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
    enrichment: {
      inferredTags: [],
    },
  };
}

async function acquireSource(context: WorkerContext) {
  if (!context.sourceObjectKey && context.submission.sourceUrl) {
    const downloaded = await downloadSourceMedia({
      submissionId: context.submission.id,
      url: context.submission.sourceUrl,
    });

    context.sourceObjectKey = downloaded.objectKey;
    context.sourcePath = downloaded.absolutePath;
    return;
  }

  if (!context.sourceObjectKey) {
    throw new Error("Submission has no source URL or original object key.");
  }

  if (context.sourceObjectKey.startsWith("local/")) {
    context.sourcePath = localDataDir(
      context.sourceObjectKey.slice("local/".length),
    );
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
  const cropSize = typeof crop.size === "number" ? crop.size : undefined;
  const dimensions = await getVideoDimensions(context.sourcePath);
  const cropRect = thumbnailCropRect({
    dimensions,
    cropX,
    cropY,
    sizeRatio: cropSize,
    fallbackSizeRatio: LEGACY_COVER_CROP_SIZE_RATIO,
    sizeBasis: cropSize === undefined ? "source-width" : "max-square",
  });

  await ffmpeg([
    "-y",
    "-ss",
    String(thumbnailSeconds),
    "-i",
    context.sourcePath,
    "-vf",
    `crop=${cropRect.size}:${cropRect.size}:${cropRect.x}:${cropRect.y},scale=720:720`,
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

  const outputDir = localDataDir("processed", input.submissionId);
  const outputPath = path.join(outputDir, input.filename);

  await mkdir(outputDir, { recursive: true });
  await copyFile(input.localPath, outputPath);

  return `local/processed/${input.submissionId}/${input.filename}`;
}

async function completeSubmission(context: WorkerContext, jobId: string) {
  const prisma = requirePrisma();
  const audioKey = context.outputs.audioKey;

  if (!audioKey) {
    throw new Error("Audio output is required before creating a Wavv.");
  }

  const transcript =
    context.enrichment.transcript ??
    context.submission.submittedTranscript?.trim() ??
    null;
  const title =
    context.enrichment.title ||
    context.submission.submittedTitle?.trim() ||
    (transcript ? titleFromTranscript(transcript) : "") ||
    "Untitled Wavv";
  const description = context.submission.submittedDescription?.trim() || null;
  const language = context.submission.submittedLanguage?.trim() || "und";
  const durationSeconds = getTrimmedDurationSeconds(context.submission);
  const baseSlug = slugify(title) || "wavv";
  const existing = await prisma.wavv.findUnique({
    where: { originalSubmissionId: context.submission.id },
    select: { id: true, slug: true },
  });
  const slug = existing?.slug ?? (await uniqueWavvSlug(baseSlug));

  return prisma.$transaction(async (transaction) => {
    const category = await transaction.category.upsert({
      where: { slug: "uncategorized" },
      update: {},
      create: {
        slug: "uncategorized",
        name: "Uncategorized",
        description: "Wavvs awaiting categorization.",
      },
    });
    const wavv = await transaction.wavv.upsert({
      where: { originalSubmissionId: context.submission.id },
      update: {
        title,
        transcript,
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
        transcript,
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

    await replaceWavvTags(transaction, wavv.id, [
      {
        source: "USER",
        tags: context.submission.submittedTags,
      },
      {
        source: "AI",
        tags: context.enrichment.inferredTags,
      },
    ]);

    if (context.enrichment.semantic) {
      await persistSemanticEnrichment(transaction, {
        wavvId: wavv.id,
        currentLanguage: language,
        enrichment: context.enrichment.semantic,
      });
    } else {
      await clearSemanticEnrichment(transaction, wavv.id);
    }

    const completedAt = new Date();
    await transaction.submission.update({
      where: { id: context.submission.id },
      data: {
        status: "PUBLISHED",
        inspectionResult: {
          ...jsonObject(context.submission.inspectionResult),
          processedAt: completedAt.toISOString(),
          sourceObjectKey: context.sourceObjectKey,
          outputs: context.outputs,
          wavvId: wavv.id,
        },
      },
    });
    await transaction.processingJob.update({
      where: { id: jobId },
      data: {
        status: "SUCCEEDED",
        completedAt,
        wavvId: wavv.id,
        output: {
          completedAt: completedAt.toISOString(),
          wavvId: wavv.id,
          outputs: context.outputs,
        },
      },
    });

    return wavv;
  });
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
    },
    select: {
      id: true,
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

async function failSubmissionProcessing(
  submissionId: string,
  jobId: string,
  message: string,
) {
  const prisma = requirePrisma();
  const completedAt = new Date();
  await prisma.$transaction([
    prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: "PROCESSING_FAILED",
        errorCode: "WORKER_FAILED",
        errorMessage: message,
      },
    }),
    prisma.processingJob.update({
      where: { id: jobId },
      data: {
        status: "FAILED",
        completedAt,
        errorMessage: message,
      },
    }),
  ]);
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
  }

  return options;
}

function printUsage() {
  console.log(`
Usage:
  npm run worker -- --submission-id=<id>
  npm run worker -- --next
  npm run worker -- --loop
`);
}

function jsonObject(value: unknown): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Prisma.JsonObject)
    : {};
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requireOpenAiApiKey() {
  const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY;

  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY or AI_API_KEY is required for worker enrichment.",
    );
  }

  return apiKey;
}
