import { config as loadDotenv } from "dotenv";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { promisify } from "node:util";

loadDotenv({ path: ".env.r2-bulk.local" });
loadDotenv({ path: ".env.vercel.local" });
loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });
dropVercelSensitivePlaceholders();
applyR2EnvAliases();
process.env.WAVVY_WORKER = "1";

const execFileAsync = promisify(execFile);
const provider = "101soundboards";
const sourceBaseUrl = "https://www.101soundboards.com";
const defaultInputPath = ".local/imports/101soundboards-bulk-import.json";
const defaultConcurrency = 8;
const defaultBoardConcurrency = 1;
const requestTimeoutMs = 20_000;
const uploadTimeoutMs = 60_000;
const defaultRestUploadIntervalMs = 125;
const wranglerConfigPath =
  "/Users/finn/Library/Preferences/.wrangler/config/default.toml";
let cloudflareOAuthToken: string | null | undefined;
let nextRestUploadAt = 0;

type ImportOptions = {
  apply: boolean;
  force: boolean;
  input: string;
  limitBoards: number;
  offsetBoards: number;
  concurrency: number;
  boardConcurrency: number;
};

type BulkImportFile = {
  boards: BulkImportBoard[];
  sounds: BulkImportSound[];
};

type BulkImportBoard = {
  provider: "101soundboards";
  externalId: string;
  title: string;
  normalizedTitle?: string;
  sourceUrl: string;
  coverImageUrl?: string;
  coverAltText?: string;
  soundCount: number;
};

type BulkImportSound = {
  provider: "101soundboards";
  externalId: string;
  title: string;
  sourceUrl: string;
  sourceBoardId: string;
  sourceBoardTitle: string;
  sourceBoardUrl: string;
  audioUrl?: string;
  imageUrl?: string;
  imageAltText?: string;
  durationSeconds?: number;
  plays?: number;
  downloads?: number;
  tags: string[];
};

type BoardApiResponse = {
  data?: {
    id: number;
    board_image_url_if_exists?: string;
    board_image_alt_text?: string;
    sounds_count: number;
    sounds: Array<{
      id: number;
      sound_file_url?: string;
      sound_duration?: number;
      sound_hits?: number;
      sound_downloads?: number;
    }>;
  };
};

type ImportResult = {
  boardId: string;
  title: string;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
};

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const input = JSON.parse(
    await readFile(options.input, "utf8"),
  ) as BulkImportFile;
  const selectedBoards = input.boards.slice(
    options.offsetBoards,
    options.offsetBoards + options.limitBoards,
  );
  const soundsByBoard = groupSoundsByBoard(input.sounds);

  console.log(
    `${options.apply ? "Importing" : "Dry run for"} ${selectedBoards.length} 101soundboards boards.`,
  );

  if (!options.apply) {
    console.log("Pass --apply to upload media and write published Wavvs.");
  }

  const { requirePrisma } = await import("@/lib/db/prisma");
  const { slugify } = await import("@/lib/validation/slug");
  const { normalizeSearch } = await import("@/lib/normalize-search");
  const prisma = requirePrisma();
  const category = options.apply
    ? await prisma.category.upsert({
        where: { slug: "101-soundboards" },
        update: { name: "101 Soundboards" },
        create: {
          slug: "101-soundboards",
          name: "101 Soundboards",
          description: "Imported 101soundboards Wavvs.",
        },
      })
    : { id: "dry-run-category" };
  const existingWavvs = new Map(
    (
      await prisma.wavv.findMany({
        where: { sourcePlatform: provider },
        select: { id: true, slug: true, sourceUrl: true },
      })
    )
      .filter((wavv) => wavv.sourceUrl)
      .map((wavv) => [wavv.sourceUrl as string, wavv]),
  );
  const usedSlugs = new Set(
    (
      await prisma.wavv.findMany({
        select: { slug: true },
      })
    ).map((wavv) => wavv.slug),
  );
  const tagRecords = options.apply
    ? await ensureTags([...soundsByBoard.values()].flat(), normalizeSearch)
    : new Map<string, string>();

  let totalCreated = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  let totalFailed = 0;
  const failures: Array<{ board: string; sound: string; error: string }> = [];

  await runWithConcurrency(
    selectedBoards,
    options.boardConcurrency,
    async (board, index) => {
      const sounds = soundsByBoard.get(board.externalId) ?? [];
      const label = `${index + 1}/${selectedBoards.length}`;

      try {
        const refreshed = await refreshBoardMedia(board);
        const imageKey =
          options.apply && refreshed.coverImageUrl
            ? await uploadBoardCover(board.externalId, refreshed.coverImageUrl)
            : sharedBoardCoverKey(board.externalId);
        const result = await importBoardSounds({
          board,
          sounds,
          refreshed,
          imageKey,
          categoryId: category.id,
          existingWavvs,
          usedSlugs,
          tagRecords,
          options,
          slugify,
          failures,
        });

        totalCreated += result.created;
        totalUpdated += result.updated;
        totalSkipped += result.skipped;
        totalFailed += result.failed;
        console.log(
          `${label} ${board.title}: created=${result.created} updated=${result.updated} skipped=${result.skipped} failed=${result.failed}`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        totalFailed += sounds.length || 1;
        failures.push({ board: board.title, sound: "*", error: message });
        console.error(
          `${label} ${board.title}: failed board import: ${message}`,
        );
      }
    },
  );

  console.log(
    `Done. created=${totalCreated} updated=${totalUpdated} skipped=${totalSkipped} failed=${totalFailed}`,
  );

  if (failures.length > 0) {
    await writeFile(
      ".local/imports/101soundboards-import-failures.json",
      `${JSON.stringify(failures, null, 2)}\n`,
    );
    process.exitCode = 1;
  }
}

async function importBoardSounds(input: {
  board: BulkImportBoard;
  sounds: BulkImportSound[];
  refreshed: Awaited<ReturnType<typeof refreshBoardMedia>>;
  imageKey: string;
  categoryId: string;
  existingWavvs: Map<
    string,
    { id: string; slug: string; sourceUrl: string | null }
  >;
  usedSlugs: Set<string>;
  tagRecords: Map<string, string>;
  options: ImportOptions;
  slugify: (value: string) => string;
  failures: Array<{ board: string; sound: string; error: string }>;
}): Promise<ImportResult> {
  const { requirePrisma } = await import("@/lib/db/prisma");
  const { wavvDerivativeKey } = await import("@/lib/storage/r2-keys");
  const prisma = requirePrisma();
  let created = 0;
  let updated = 0;
  const skipped = 0;
  let failed = 0;

  await runWithConcurrency(
    input.sounds,
    input.options.concurrency,
    async (sound) => {
      const existing = input.existingWavvs.get(sound.sourceUrl);

      const refreshedSound = input.refreshed.soundsById.get(sound.externalId);
      const audioUrl = refreshedSound?.audioUrl ?? sound.audioUrl;

      try {
        const wavvId = existing?.id ?? randomUUID();
        const slug =
          existing?.slug ??
          uniqueSlug(input.slugify(sound.title) || "wavv", input.usedSlugs);
        const audioKey = wavvDerivativeKey(wavvId, "audio");
        const data = {
          title: sound.title,
          language: "und",
          categoryId: input.categoryId,
          sourceName: sound.sourceBoardTitle,
          sourceUrl: sound.sourceUrl,
          sourcePlatform: provider,
          imageKey: input.imageKey,
          audioKey,
          videoKey: null,
          durationSeconds:
            refreshedSound?.durationSeconds ?? sound.durationSeconds ?? 1,
          contentHash: contentHash(sound),
          status: "PUBLISHED" as const,
          publishedAt: new Date(),
          playCount: sound.plays ?? 0,
          downloadCount: sound.downloads ?? 0,
        };

        if (input.options.apply) {
          if (!existing || input.options.force) {
            if (!audioUrl) {
              failed += 1;
              input.failures.push({
                board: input.board.title,
                sound: sound.title,
                error: "Missing audio URL",
              });
              return;
            }

            const audio = await downloadBuffer(audioUrl);

            await putObject({
              key: audioKey,
              body: audio,
              contentType: "audio/mpeg",
            });
          }

          const wavv = existing
            ? await prisma.wavv.update({
                where: { id: existing.id },
                data,
                select: { id: true, slug: true },
              })
            : await prisma.wavv.create({
                data: {
                  id: wavvId,
                  slug,
                  ...data,
                },
                select: { id: true, slug: true },
              });

          await syncWavvTags(wavv.id, sound.tags, input.tagRecords);
          input.existingWavvs.set(sound.sourceUrl, {
            id: wavv.id,
            slug: wavv.slug,
            sourceUrl: sound.sourceUrl,
          });
        }

        if (existing) {
          updated += 1;
        } else {
          created += 1;
        }
      } catch (error) {
        failed += 1;
        input.failures.push({
          board: input.board.title,
          sound: sound.title,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
  );

  return {
    boardId: input.board.externalId,
    title: input.board.title,
    created,
    updated,
    skipped,
    failed,
  };
}

async function refreshBoardMedia(board: BulkImportBoard) {
  const url = new URL(`/api/v1/boards/${board.externalId}`, sourceBaseUrl);

  url.searchParams.set("per_page", String(Math.min(board.soundCount, 1000)));
  url.searchParams.set("page", "1");

  const response = await fetch(url, {
    headers: {
      accept: "application/json",
      "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
    },
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Board refresh failed: HTTP ${response.status}`);
  }

  const payload = (await response.json()) as BoardApiResponse;

  if (!payload.data) {
    throw new Error("Board refresh did not return data.");
  }

  return {
    coverImageUrl:
      payload.data.board_image_url_if_exists ?? board.coverImageUrl,
    coverAltText: payload.data.board_image_alt_text ?? board.coverAltText,
    soundsById: new Map(
      payload.data.sounds.map((sound) => [
        String(sound.id),
        {
          audioUrl: sound.sound_file_url,
          durationSeconds:
            typeof sound.sound_duration === "number"
              ? Math.round((sound.sound_duration / 1000) * 10) / 10
              : undefined,
          plays: sound.sound_hits,
          downloads: sound.sound_downloads,
        },
      ]),
    ),
  };
}

async function uploadBoardCover(boardId: string, url: string) {
  const imageKey = sharedBoardCoverKey(boardId);
  const image = await downloadBuffer(url);

  await putObject({
    key: imageKey,
    body: image,
    contentType: contentTypeForImageUrl(url),
  });

  return imageKey;
}

async function syncWavvTags(
  wavvId: string,
  tags: string[],
  tagRecords: Map<string, string>,
) {
  const { requirePrisma } = await import("@/lib/db/prisma");
  const { normalizeSearch } = await import("@/lib/normalize-search");
  const prisma = requirePrisma();
  const tagIds = [
    ...new Set(
      tags
        .map((tag) => slugForTag(tag, normalizeSearch))
        .map((slug) => tagRecords.get(slug))
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  await prisma.wavvTag.deleteMany({
    where: {
      wavvId,
      source: "IMPORTED",
    },
  });

  if (tagIds.length === 0) {
    return;
  }

  await prisma.wavvTag.createMany({
    data: tagIds.map((tagId) => ({
      wavvId,
      tagId,
      source: "IMPORTED",
    })),
    skipDuplicates: true,
  });
}

async function ensureTags(
  sounds: BulkImportSound[],
  normalizeSearch: (value: string) => string,
) {
  const { requirePrisma } = await import("@/lib/db/prisma");
  const prisma = requirePrisma();
  const tags = [
    ...new Map(
      sounds
        .flatMap((sound) => sound.tags)
        .map((tag) => {
          const normalizedName = normalizeSearch(tag);
          const slug = slugForTag(tag, normalizeSearch);

          return slug
            ? [
                slug,
                {
                  slug,
                  name: tag.trim().toLowerCase(),
                  normalizedName,
                },
              ]
            : null;
        })
        .filter(
          (
            tag,
          ): tag is [
            string,
            { slug: string; name: string; normalizedName: string },
          ] => Boolean(tag),
        ),
    ).values(),
  ];

  if (tags.length > 0) {
    await prisma.tag.createMany({
      data: tags,
      skipDuplicates: true,
    });
  }

  return new Map(
    (
      await prisma.tag.findMany({
        where: { slug: { in: tags.map((tag) => tag.slug) } },
        select: { id: true, slug: true },
      })
    ).map((tag) => [tag.slug, tag.id]),
  );
}

async function putObject(input: {
  key: string;
  body: Uint8Array;
  contentType: string;
}) {
  if (hasR2S3Credentials()) {
    const { mediaStorage } = await import("@/lib/storage/media-storage");

    await mediaStorage.putObject({
      key: input.key,
      body: Buffer.from(input.body),
      contentType: input.contentType,
    });
    return;
  }

  if (hasCloudflareR2RestCredentials()) {
    await putObjectWithCloudflareRest(input);
    return;
  }

  const bucket = process.env.R2_BUCKET_NAME;

  if (!bucket) {
    throw new Error("R2_BUCKET_NAME is required for Wrangler uploads.");
  }

  const tempPath = `.local/imports/upload-${randomUUID()}`;

  await writeFile(tempPath, input.body);
  try {
    await execFileAsync(
      "wrangler",
      [
        "r2",
        "object",
        "put",
        `${bucket}/${input.key}`,
        "--file",
        tempPath,
        "--content-type",
        input.contentType,
        "--cache-control",
        "public, max-age=31536000, immutable",
        "--remote",
        "--force",
      ],
      { maxBuffer: 1024 * 1024 * 8 },
    );
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

async function putObjectWithCloudflareRest(input: {
  key: string;
  body: Uint8Array;
  contentType: string;
}) {
  const accountId = process.env.R2_ACCOUNT_ID;
  const bucket = process.env.R2_BUCKET_NAME;
  const token = await getCloudflareApiToken();

  if (!accountId || !bucket || !token) {
    throw new Error("Cloudflare R2 REST credentials are incomplete.");
  }

  const encodedKey = input.key.split("/").map(encodeURIComponent).join("/");
  const body = Buffer.from(input.body);
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 8; attempt += 1) {
    await waitForRestUploadSlot();

    try {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodedKey}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${token}`,
            "cache-control": "public, max-age=31536000, immutable",
            "content-length": String(body.byteLength),
            "content-type": input.contentType,
            "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
          },
          body,
          signal: AbortSignal.timeout(uploadTimeoutMs),
        },
      );

      if (response.ok) {
        return;
      }

      const responseText = await response.text();
      lastError = new Error(
        `Cloudflare R2 REST upload failed: HTTP ${response.status} ${responseText}`,
      );

      if (response.status !== 429 && response.status < 500) {
        throw lastError;
      }

      await sleep(
        restUploadBackoffMs(attempt, response.headers.get("retry-after")),
      );
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (attempt >= 8) {
        break;
      }

      await sleep(restUploadBackoffMs(attempt));
    }
  }

  throw lastError ?? new Error("Cloudflare R2 REST upload failed.");
}

async function downloadBuffer(url: string) {
  const maxAttempts = 5;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });

      if (!response.ok) {
        throw new Error(`${url} failed: HTTP ${response.status}`);
      }

      const contentType = response.headers.get("content-type") ?? "";

      if (contentType.startsWith("text/")) {
        throw new Error(`${url} returned ${contentType}.`);
      }

      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (attempt < maxAttempts) {
        await sleep(500 * attempt * attempt);
      }
    }
  }

  try {
    return await downloadBufferWithCurl(url);
  } catch (curlError) {
    throw lastError ?? curlError ?? new Error(`${url} failed.`);
  }
}

async function downloadBufferWithCurl(url: string) {
  const tempPath = `.local/imports/download-${randomUUID()}`;

  try {
    await execFileAsync(
      "curl",
      [
        "--location",
        "--fail",
        "--silent",
        "--show-error",
        "--max-time",
        String(Math.ceil(requestTimeoutMs / 1000)),
        "--retry",
        "3",
        "--retry-delay",
        "1",
        "--retry-all-errors",
        "--user-agent",
        "WavvyMvpImporter/0.1 (+https://wavvy.local)",
        "--output",
        tempPath,
        url,
      ],
      { maxBuffer: 1024 * 1024 * 8 },
    );

    return new Uint8Array(await readFile(tempPath));
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

function groupSoundsByBoard(sounds: BulkImportSound[]) {
  const grouped = new Map<string, BulkImportSound[]>();

  for (const sound of sounds) {
    const boardSounds = grouped.get(sound.sourceBoardId) ?? [];

    boardSounds.push(sound);
    grouped.set(sound.sourceBoardId, boardSounds);
  }

  return grouped;
}

function uniqueSlug(baseSlug: string, usedSlugs: Set<string>) {
  let slug = baseSlug;
  let suffix = 2;

  while (usedSlugs.has(slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  usedSlugs.add(slug);

  return slug;
}

function slugForTag(tag: string, normalizeSearch: (value: string) => string) {
  return normalizeSearch(tag).replace(/\s+/g, "-").slice(0, 96);
}

function sharedBoardCoverKey(boardId: string) {
  return `imports/101soundboards/boards/${boardId}/cover.jpg`;
}

function contentTypeForImageUrl(url: string) {
  return url.toLowerCase().endsWith(".webp") ? "image/webp" : "image/jpeg";
}

function contentHash(sound: BulkImportSound) {
  return createHash("sha256")
    .update(`${sound.provider}:${sound.externalId}`)
    .digest("hex");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRestUploadSlot() {
  const interval =
    Number(process.env.R2_REST_UPLOAD_INTERVAL_MS) ||
    defaultRestUploadIntervalMs;
  const now = Date.now();
  const waitMs = Math.max(0, nextRestUploadAt - now);

  nextRestUploadAt = Math.max(now, nextRestUploadAt) + interval;

  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

function restUploadBackoffMs(attempt: number, retryAfter?: string | null) {
  const retryAfterSeconds = Number(retryAfter);

  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return retryAfterSeconds * 1000;
  }

  return Math.min(30_000, 750 * attempt * attempt) + Math.random() * 500;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  callback: (item: T, index: number) => Promise<void>,
) {
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      await callback(items[index], index);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
}

function hasR2S3Credentials() {
  return Boolean(
    isUsableSecret(process.env.R2_ACCESS_KEY_ID) &&
    isUsableSecret(process.env.R2_SECRET_ACCESS_KEY),
  );
}

function hasCloudflareR2RestCredentials() {
  return Boolean(
    isUsableSecret(process.env.R2_ACCOUNT_ID) &&
    isUsableSecret(process.env.R2_BUCKET_NAME) &&
    (isUsableSecret(process.env.CLOUDFLARE_API_TOKEN) ||
      isUsableSecret(process.env.CLOUDFLARE_OAUTH_TOKEN) ||
      wranglerConfigPath),
  );
}

async function getCloudflareApiToken() {
  if (cloudflareOAuthToken !== undefined) {
    return cloudflareOAuthToken;
  }

  cloudflareOAuthToken =
    process.env.CLOUDFLARE_API_TOKEN ??
    process.env.CLOUDFLARE_OAUTH_TOKEN ??
    (await readWranglerOAuthToken());

  return cloudflareOAuthToken;
}

async function readWranglerOAuthToken() {
  try {
    const config = await readFile(wranglerConfigPath, "utf8");
    const match = config.match(/^oauth_token\s*=\s*"([^"]+)"/m);

    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function dropVercelSensitivePlaceholders() {
  for (const [key, value] of Object.entries(process.env)) {
    if (value === "[SENSITIVE]") {
      delete process.env[key];
    }
  }
}

function applyR2EnvAliases() {
  if (
    !isUsableSecret(process.env.R2_ACCESS_KEY_ID) &&
    isUsableSecret(process.env.CLOUDFLARE_ACCESS_KEY_ID)
  ) {
    process.env.R2_ACCESS_KEY_ID = process.env.CLOUDFLARE_ACCESS_KEY_ID;
  }

  if (
    !isUsableSecret(process.env.R2_SECRET_ACCESS_KEY) &&
    isUsableSecret(process.env.CLOUDFLARE_SECRET_ACCESS_KEY)
  ) {
    process.env.R2_SECRET_ACCESS_KEY = process.env.CLOUDFLARE_SECRET_ACCESS_KEY;
  }

  if (
    !isUsableSecret(process.env.R2_ACCOUNT_ID) &&
    isUsableSecret(process.env.CLOUDFLARE_ACCOUNT_ID)
  ) {
    process.env.R2_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
  }

  if (
    !isUsableSecret(process.env.R2_PUBLIC_BASE_URL) &&
    isUsableSecret(process.env.R2_PUBLIC_BUCKET_URL)
  ) {
    process.env.R2_PUBLIC_BASE_URL = process.env.R2_PUBLIC_BUCKET_URL;
  }
}

function isUsableSecret(value?: string) {
  return Boolean(value && value !== "[SENSITIVE]");
}

function parseArgs(args: string[]): ImportOptions {
  const parsed: Record<string, string | boolean> = {};

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (!arg.startsWith("--")) {
      continue;
    }

    const [key, value] = arg.slice(2).split("=", 2);

    if (value !== undefined) {
      parsed[key] = value;
      continue;
    }

    const next = args[index + 1];

    if (next && !next.startsWith("--")) {
      parsed[key] = next;
      index += 1;
      continue;
    }

    parsed[key] = true;
  }

  return {
    apply: Boolean(parsed.apply),
    force: Boolean(parsed.force),
    input: String(parsed.input ?? defaultInputPath),
    limitBoards:
      parsed.limitBoards === undefined
        ? Number.POSITIVE_INFINITY
        : Number(parsed.limitBoards) || 0,
    offsetBoards:
      parsed.offsetBoards === undefined ? 0 : Number(parsed.offsetBoards) || 0,
    concurrency:
      parsed.concurrency === undefined
        ? defaultConcurrency
        : Math.max(1, Number(parsed.concurrency) || defaultConcurrency),
    boardConcurrency:
      parsed.boardConcurrency === undefined
        ? defaultBoardConcurrency
        : Math.max(
            1,
            Number(parsed.boardConcurrency) || defaultBoardConcurrency,
          ),
  };
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
