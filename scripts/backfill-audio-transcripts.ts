import { config as loadDotenv } from "dotenv";
import { access, readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";

loadDotenv({ path: ".env", override: false });
loadDotenv({ path: ".env.local", override: true });
loadDotenv({ path: ".env.r2-bulk.local", override: true });

process.env.WAVVY_WORKER = "1";

const defaultConcurrency = 2;
const supportedExtensions = new Set([
  ".flac",
  ".m4a",
  ".mp3",
  ".mp4",
  ".mpeg",
  ".mpga",
  ".ogg",
  ".wav",
  ".webm",
]);

type Options = {
  apply: boolean;
  force: boolean;
  limit?: number;
  wavvId?: string;
  concurrency: number;
};

type WavvForBackfill = {
  id: string;
  slug: string;
  title: string;
  transcript: string | null;
  audioKey: string;
};

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const { requirePrisma } = await import("@/lib/db/prisma");
  const prisma = requirePrisma();
  const wavvs = await prisma.wavv.findMany({
    where: options.wavvId ? { id: options.wavvId } : undefined,
    orderBy: { id: "asc" },
    take: options.limit,
    select: {
      id: true,
      slug: true,
      title: true,
      transcript: true,
      audioKey: true,
    },
  });
  const candidates = wavvs.filter(
    (wavv) => options.force || !wavv.transcript?.trim(),
  );

  console.log(
    `${options.apply ? "Backfilling" : "Dry run:"} ${candidates.length} of ${wavvs.length} selected Wavvs need transcription.`,
  );

  if (!options.apply) {
    console.log(
      "No API calls or database writes were made. Pass --apply to run the backfill.",
    );
    await prisma.$disconnect();
    return;
  }

  const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY or AI_API_KEY is required with --apply.");
  }

  let updated = 0;
  let failed = 0;

  await runWithConcurrency(
    candidates,
    options.concurrency,
    async (wavv, index) => {
      const label = `${index + 1}/${candidates.length} ${wavv.slug}`;

      try {
        const transcript = await transcribeWavv(wavv, apiKey);
        const { inferMajorAudioTags, titleFromTranscript } =
          await import("@/lib/ai/audio-backfill");
        const inferredTags = inferMajorAudioTags({
          transcript,
          title: wavv.title,
        });
        const title = wavv.title.trim()
          ? undefined
          : titleFromTranscript(transcript) || "Untitled Wavv";

        await prisma.$transaction(async (transaction) => {
          await transaction.wavv.update({
            where: { id: wavv.id },
            data: {
              transcript,
              ...(title ? { title } : {}),
            },
          });

          for (const name of inferredTags) {
            const tag = await transaction.tag.upsert({
              where: { slug: name },
              update: {},
              create: {
                slug: name,
                name,
                normalizedName: name,
              },
            });

            await transaction.wavvTag.upsert({
              where: {
                wavvId_tagId_source: {
                  wavvId: wavv.id,
                  tagId: tag.id,
                  source: "AI",
                },
              },
              update: {},
              create: {
                wavvId: wavv.id,
                tagId: tag.id,
                source: "AI",
              },
            });
          }
        });

        updated += 1;
        console.log(
          `${label}: updated${title ? ` title="${title}"` : ""}${inferredTags.length ? ` tags=${inferredTags.join(",")}` : ""}`,
        );
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`${label}: failed: ${message}`);
      }
    },
  );

  console.log(`Done. updated=${updated} failed=${failed}`);
  await prisma.$disconnect();

  if (failed > 0) {
    process.exitCode = 1;
  }
}

async function transcribeWavv(wavv: WavvForBackfill, apiKey: string) {
  const audio = await loadAudio(wavv.audioKey);
  const { transcribeAudio } = await import("@/lib/ai/transcription");

  return transcribeAudio({
    apiKey,
    ...audio,
    title: wavv.title,
    model: process.env.TRANSCRIPTION_MODEL,
  });
}

async function loadAudio(audioKey: string) {
  const localPath = resolve("public", "media", audioKey);
  const publicMediaRoot = `${resolve("public", "media")}/`;

  if (localPath.startsWith(publicMediaRoot) && (await fileExists(localPath))) {
    const bytes = await readFile(localPath);

    return {
      bytes: new Uint8Array(bytes),
      contentType: contentTypeForKey(audioKey),
      fileName: fileNameForKey(audioKey),
    };
  }

  const { mediaStorage } = await import("@/lib/storage/media-storage");
  const object = await mediaStorage.getObject({ key: audioKey });
  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());

  return {
    bytes,
    contentType: object.contentType ?? contentTypeForKey(audioKey),
    fileName: fileNameForKey(audioKey),
  };
}

function fileNameForKey(key: string) {
  const candidate = key.split("/").at(-1) || "audio.mp3";
  const extension = extname(candidate).toLowerCase();

  return supportedExtensions.has(extension) ? candidate : `${candidate}.mp3`;
}

function contentTypeForKey(key: string) {
  const extension = extname(key).toLowerCase();
  const contentTypes: Record<string, string> = {
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".mpeg": "audio/mpeg",
    ".mpga": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".webm": "audio/webm",
  };

  return contentTypes[extension] ?? "audio/mpeg";
}

async function fileExists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function parseOptions(args: string[]): Options {
  const options: Options = {
    apply: false,
    force: false,
    concurrency: defaultConcurrency,
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (argument === "--apply") {
      options.apply = true;
    } else if (argument === "--force") {
      options.force = true;
    } else if (argument === "--limit") {
      options.limit = positiveInteger(args[++index], "--limit");
    } else if (argument === "--id") {
      options.wavvId = requiredValue(args[++index], "--id");
    } else if (argument === "--concurrency") {
      options.concurrency = positiveInteger(args[++index], "--concurrency");
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  return options;
}

function positiveInteger(value: string | undefined, flag: string) {
  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${flag} must be a positive integer.`);
  }

  return parsed;
}

function requiredValue(value: string | undefined, flag: string) {
  if (!value || value.startsWith("--")) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<void>,
) {
  let nextIndex = 0;

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        await task(items[index], index);
      }
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
