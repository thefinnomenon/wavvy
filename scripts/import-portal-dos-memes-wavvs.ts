import { config as loadDotenv } from "dotenv";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { promisify } from "node:util";

loadDotenv({ path: ".env.vercel.local" });
loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });
dropVercelSensitivePlaceholders();
applyR2EnvAliases();
process.env.WAVVY_WORKER = "1";

const provider = "portal-dos-memes";
const defaultInputPath = ".local/imports/portal-dos-memes-audios.csv";
const defaultConcurrency = 6;
const requestTimeoutMs = 30_000;
const uploadTimeoutMs = 60_000;
const execFileAsync = promisify(execFile);
const wranglerConfigPath =
  "/Users/finn/Library/Preferences/.wrangler/config/default.toml";
let cloudflareOAuthToken: string | null | undefined;

type ImportOptions = {
  apply: boolean;
  force: boolean;
  input: string;
  concurrency: number;
};

type SourceRecord = {
  id: string;
  title: string;
  categories: string;
  downloads: number;
  durationSeconds: number;
  detailUrl: string;
  audioUrl: string;
};

type ImportResult =
  | { status: "created"; title: string }
  | { status: "updated"; title: string }
  | { status: "skipped"; title: string }
  | { status: "failed"; title: string; error: string };

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const records = (await readCsv(options.input)).filter(
    (record) => record.downloads > 100,
  );

  console.log(
    `${options.apply ? "Importing" : "Dry run for"} ${records.length} Portal dos Memes Wavvs.`,
  );
  if (!options.apply) {
    console.log("Pass --apply to upload audio and write published Wavvs.");
  }

  const { requirePrisma } = await import("@/lib/db/prisma");
  const { slugify } = await import("@/lib/validation/slug");
  const { wavvDerivativeKey } = await import("@/lib/storage/r2-keys");
  const prisma = requirePrisma();

  const category = options.apply
    ? await prisma.category.upsert({
        where: { slug: provider },
        update: { name: "Portal dos Memes" },
        create: {
          slug: provider,
          name: "Portal dos Memes",
          description: "Brazilian audio memes imported from Portal dos Memes.",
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

  const results = await mapConcurrent(
    records,
    options.concurrency,
    async (record, index): Promise<ImportResult> => {
      const existing = existingWavvs.get(record.detailUrl);
      const label = `${index + 1}/${records.length} ${record.title}`;

      try {
        if (existing && !options.force) {
          console.log(`${label} -> skipped`);
          return { status: "skipped", title: record.title };
        }

        const wavvId = existing?.id ?? randomUUID();
        const slug =
          existing?.slug ??
          uniqueSlug(slugify(record.title) || "wavv", usedSlugs);
        const audioKey = wavvDerivativeKey(wavvId, "audio");

        if (options.apply) {
          const audio = await downloadAudio(record.audioUrl);
          await putObject({
            key: audioKey,
            body: Buffer.from(audio),
            contentType: "audio/mpeg",
          });

          const data = {
            title: record.title,
            language: "pt-BR",
            categoryId: category.id,
            sourceName: "Portal dos Memes",
            sourceUrl: record.detailUrl,
            sourcePlatform: provider,
            imageKey: null,
            audioKey,
            videoKey: null,
            durationSeconds: record.durationSeconds,
            contentHash: createHash("sha256")
              .update(`${provider}:${record.id}`)
              .digest("hex"),
            status: "PUBLISHED" as const,
            publishedAt: new Date(),
            playCount: 0,
            downloadCount: 0,
          };

          const wavv = existing
            ? await prisma.wavv.update({
                where: { id: existing.id },
                data,
                select: { id: true, slug: true },
              })
            : await prisma.wavv.create({
                data: { id: wavvId, slug, ...data },
                select: { id: true, slug: true },
              });

          existingWavvs.set(record.detailUrl, {
            id: wavv.id,
            slug: wavv.slug,
            sourceUrl: record.detailUrl,
          });
        }

        const status = existing ? "updated" : "created";
        console.log(`${label} -> ${status}`);
        return { status, title: record.title };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`${label} -> failed: ${message}`);
        return { status: "failed", title: record.title, error: message };
      }
    },
  );

  const counts = {
    created: results.filter((result) => result.status === "created").length,
    updated: results.filter((result) => result.status === "updated").length,
    skipped: results.filter((result) => result.status === "skipped").length,
    failed: results.filter((result) => result.status === "failed").length,
  };
  console.log(
    `Done. created=${counts.created} updated=${counts.updated} skipped=${counts.skipped} failed=${counts.failed}`,
  );

  if (counts.failed > 0) {
    process.exitCode = 1;
  }
}

async function downloadAudio(url: string) {
  const response = await fetch(url, {
    headers: {
      accept: "audio/mpeg,audio/*",
      "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
    },
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.startsWith("text/")) {
    throw new Error(`${url} returned ${contentType}`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

async function putObject(input: {
  key: string;
  body: Uint8Array;
  contentType: string;
}) {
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
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodedKey}`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "cache-control": "public, max-age=31536000, immutable",
        "content-length": String(input.body.byteLength),
        "content-type": input.contentType,
        "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
      },
      body: Buffer.from(input.body),
      signal: AbortSignal.timeout(uploadTimeoutMs),
    },
  );

  if (!response.ok) {
    throw new Error(
      `Cloudflare R2 REST upload failed: HTTP ${response.status} ${await response.text()}`,
    );
  }
}

function hasCloudflareR2RestCredentials() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_BUCKET_NAME &&
    (process.env.CLOUDFLARE_API_TOKEN ||
      process.env.CLOUDFLARE_OAUTH_TOKEN ||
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
    return config.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function readCsv(filePath: string): Promise<SourceRecord[]> {
  const rows = parseCsv(await readFile(filePath, "utf8"));
  const [headers, ...values] = rows;
  const index = new Map(headers.map((header, position) => [header, position]));

  return values
    .filter((row) => row.some(Boolean))
    .map((row) => ({
      id: row[index.get("id") ?? -1] ?? "",
      title: row[index.get("title") ?? -1] ?? "",
      categories: row[index.get("categories") ?? -1] ?? "",
      downloads: Number(row[index.get("downloads") ?? -1] ?? 0),
      durationSeconds: Number(row[index.get("duration_seconds") ?? -1] ?? 0),
      detailUrl: row[index.get("detail_url") ?? -1] ?? "",
      audioUrl: row[index.get("audio_url") ?? -1] ?? "",
    }))
    .filter(
      (record) =>
        record.id &&
        record.title &&
        record.detailUrl &&
        record.audioUrl &&
        record.durationSeconds > 0,
    );
}

function parseCsv(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];

    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && input[index + 1] === "\n") {
        index += 1;
      }
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  if (value || row.length > 0) {
    row.push(value);
    rows.push(row);
  }

  return rows;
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

async function mapConcurrent<T, R>(
  values: T[],
  concurrency: number,
  callback: (value: T, index: number) => Promise<R>,
) {
  const results = new Array<R>(values.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await callback(values[index], index);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, () =>
      worker(),
    ),
  );
  return results;
}

function dropVercelSensitivePlaceholders() {
  for (const [key, value] of Object.entries(process.env)) {
    if (value === "[SENSITIVE]") {
      delete process.env[key];
    }
  }
}

function applyR2EnvAliases() {
  process.env.R2_ACCESS_KEY_ID ||= process.env.CLOUDFLARE_ACCESS_KEY_ID;
  process.env.R2_SECRET_ACCESS_KEY ||= process.env.CLOUDFLARE_SECRET_ACCESS_KEY;
  process.env.R2_ACCOUNT_ID ||= process.env.CLOUDFLARE_ACCOUNT_ID;
  process.env.R2_PUBLIC_BASE_URL ||= process.env.R2_PUBLIC_BUCKET_URL;
}

function parseArgs(args: string[]): ImportOptions {
  const parsed: Record<string, string | boolean> = {};

  for (const argument of args) {
    if (!argument.startsWith("--")) continue;
    const [key, value] = argument.slice(2).split("=", 2);
    parsed[key] = value ?? true;
  }

  return {
    apply: Boolean(parsed.apply),
    force: Boolean(parsed.force),
    input: String(parsed.input ?? defaultInputPath),
    concurrency: Math.max(
      1,
      Number(parsed.concurrency ?? defaultConcurrency) || defaultConcurrency,
    ),
  };
}

void main();
