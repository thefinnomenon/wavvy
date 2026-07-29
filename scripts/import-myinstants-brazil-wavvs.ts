import { config as loadDotenv } from "dotenv";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

loadDotenv({ path: ".env.r2-bulk.local" });
loadDotenv({ path: ".env.vercel.local" });
loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });
dropSensitivePlaceholders();
applyR2EnvAliases();
process.env.WAVVY_WORKER = "1";

const execFileAsync = promisify(execFile);
const provider = "myinstants-br";
const sourceBaseUrl = "https://www.myinstants.com";
const feedUrl = `${sourceBaseUrl}/pt/index/br/`;
const requestTimeoutMs = 30_000;
const defaultConcurrency = 6;
const defaultPageDelayMs = 150;

type Options = {
  apply: boolean;
  concurrency: number;
  limit: number;
  maxDurationSeconds: number;
  maxPages: number;
  pageDelayMs: number;
};

type Instant = {
  audioUrl: string;
  sourceUrl: string;
  title: string;
};

type ImportResult =
  | { status: "created"; title: string }
  | { status: "excluded"; title: string }
  | { status: "skipped"; title: string }
  | { status: "failed"; title: string; error: string };

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const instants = (await scrapeFeed(options)).slice(0, options.limit);
  console.log(
    `${options.apply ? "Importing" : "Dry run for"} ${instants.length} Myinstants Brazil Wavvs.`,
  );

  if (!options.apply) {
    console.log("Pass --apply to upload audio and publish the Wavvs.");
  }

  const { requirePrisma } = await import("@/lib/db/prisma");
  const { slugify } = await import("@/lib/validation/slug");
  const { wavvDerivativeKey } = await import("@/lib/storage/r2-keys");
  const prisma = requirePrisma();
  const r2 = options.apply ? createR2Client() : null;
  if (options.apply && r2) {
    const overlong = await prisma.wavv.findMany({
      where: {
        sourcePlatform: provider,
        durationSeconds: { gt: options.maxDurationSeconds },
      },
      select: { id: true, audioKey: true },
    });
    console.log(
      `Removing ${overlong.length} existing Myinstants Wavvs over ${options.maxDurationSeconds} seconds.`,
    );
    for (const wavv of overlong) {
      await prisma.wavv.delete({ where: { id: wavv.id } });
      await r2.send(
        new DeleteObjectCommand({
          Bucket: requiredEnv("R2_BUCKET_NAME"),
          Key: wavv.audioKey,
        }),
      );
    }
  }
  const category = options.apply
    ? await prisma.category.upsert({
        where: { slug: provider },
        update: { name: "Myinstants Brasil" },
        create: {
          slug: provider,
          name: "Myinstants Brasil",
          description: "Popular Brazilian sounds sourced from Myinstants.",
        },
      })
    : { id: "dry-run-category" };
  const existingSourceUrls = new Set(
    (
      await prisma.wavv.findMany({
        where: { sourcePlatform: provider },
        select: { sourceUrl: true },
      })
    )
      .map((wavv) => wavv.sourceUrl)
      .filter((url): url is string => Boolean(url)),
  );
  const usedSlugs = new Set(
    (
      await prisma.wavv.findMany({
        select: { slug: true },
      })
    ).map((wavv) => wavv.slug),
  );
  const results = await mapConcurrent(
    instants,
    options.concurrency,
    async (instant, index): Promise<ImportResult> => {
      const label = `${index + 1}/${instants.length} ${instant.title}`;
      if (existingSourceUrls.has(instant.sourceUrl)) {
        console.log(`${label} -> skipped`);
        return { status: "skipped", title: instant.title };
      }

      try {
        if (!options.apply) {
          console.log(`${label} -> would create`);
          return { status: "created", title: instant.title };
        }

        const audio = await downloadAudio(instant.audioUrl);
        const wavvId = randomUUID();
        const audioKey = wavvDerivativeKey(wavvId, "audio");
        const durationSeconds = await probeDuration(audio);
        if (durationSeconds > options.maxDurationSeconds) {
          console.log(
            `${label} -> excluded (${durationSeconds.toFixed(1)}s exceeds ${options.maxDurationSeconds}s)`,
          );
          return { status: "excluded", title: instant.title };
        }
        const slug = uniqueSlug(slugify(instant.title) || "wavv", usedSlugs);

        await r2?.send(
          new PutObjectCommand({
            Bucket: requiredEnv("R2_BUCKET_NAME"),
            Key: audioKey,
            Body: audio,
            ContentType: "audio/mpeg",
            CacheControl: "public, max-age=31536000, immutable",
          }),
        );
        await prisma.wavv.create({
          data: {
            id: wavvId,
            slug,
            title: instant.title,
            language: "pt-BR",
            categoryId: category.id,
            sourceName: "Myinstants",
            sourceUrl: instant.sourceUrl,
            sourcePlatform: provider,
            audioKey,
            durationSeconds,
            contentHash: createHash("sha256").update(audio).digest("hex"),
            status: "PUBLISHED",
            publishedAt: new Date(),
          },
        });
        existingSourceUrls.add(instant.sourceUrl);
        console.log(`${label} -> created`);
        return { status: "created", title: instant.title };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`${label} -> failed: ${message}`);
        return { status: "failed", title: instant.title, error: message };
      }
    },
  );

  const counts = {
    created: results.filter((result) => result.status === "created").length,
    excluded: results.filter((result) => result.status === "excluded").length,
    skipped: results.filter((result) => result.status === "skipped").length,
    failed: results.filter((result) => result.status === "failed").length,
  };
  console.log(
    `Done. created=${counts.created} excluded=${counts.excluded} skipped=${counts.skipped} failed=${counts.failed}`,
  );
  if (counts.failed > 0) process.exitCode = 1;
}

async function scrapeFeed(options: Options) {
  const instants = new Map<string, Instant>();

  for (let page = 1; page <= options.maxPages; page += 1) {
    const url = new URL(feedUrl);
    url.searchParams.set("page", String(page));
    const response = await fetch(url, {
      headers: {
        accept: "text/html",
        "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
      },
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (response.status === 404 && page > 1) {
      console.log(`Reached the end of the feed at page ${page}.`);
      break;
    }
    if (!response.ok) {
      throw new Error(
        `Myinstants page ${page} returned HTTP ${response.status}`,
      );
    }

    const pageInstants = parseFeedPage(await response.text());
    console.log(`Scraped page ${page}: ${pageInstants.length} sounds`);
    if (pageInstants.length === 0) break;
    for (const instant of pageInstants) {
      instants.set(instant.sourceUrl, instant);
    }
    if (pageInstants.length < 36) break;
    await delay(options.pageDelayMs);
  }

  return [...instants.values()];
}

function parseFeedPage(html: string): Instant[] {
  const records: Instant[] = [];
  const pattern =
    /<button class="small-button" onclick="play\('([^']+)'[\s\S]*?<a href="([^"]+)" class="instant-link[^"]*">([\s\S]*?)<\/a>/g;

  for (const match of html.matchAll(pattern)) {
    records.push({
      audioUrl: new URL(decodeHtml(match[1]), sourceBaseUrl).href,
      sourceUrl: new URL(decodeHtml(match[2]), sourceBaseUrl).href,
      title: decodeHtml(match[3].replace(/<[^>]+>/g, "")).trim(),
    });
  }
  return records.filter(
    (record) => record.title && record.audioUrl && record.sourceUrl,
  );
}

function decodeHtml(value: string) {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

async function downloadAudio(url: string) {
  const response = await fetch(url, {
    headers: {
      accept: "audio/mpeg,audio/*",
      referer: feedUrl,
      "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
    },
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("audio/")) {
    throw new Error(`${url} returned unexpected ${contentType || "content"}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function probeDuration(audio: Buffer) {
  const directory = await mkdtemp(join(tmpdir(), "wavvy-myinstants-"));
  const file = join(directory, "audio.mp3");
  try {
    await writeFile(file, audio);
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      file,
    ]);
    const duration = Number(stdout.trim());
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("ffprobe did not return a valid duration");
    }
    return duration;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function createR2Client() {
  const accountId = requiredEnv("R2_ACCOUNT_ID");
  return new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requiredEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requiredEnv("R2_SECRET_ACCESS_KEY"),
    },
  });
}

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function uniqueSlug(base: string, used: Set<string>) {
  let slug = base;
  let suffix = 2;
  while (used.has(slug)) slug = `${base}-${suffix++}`;
  used.add(slug);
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
      const index = nextIndex++;
      results[index] = await callback(values[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, worker),
  );
  return results;
}

function delay(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function dropSensitivePlaceholders() {
  for (const [key, value] of Object.entries(process.env)) {
    if (value === "[SENSITIVE]") delete process.env[key];
  }
}

function applyR2EnvAliases() {
  process.env.R2_ACCESS_KEY_ID ||= process.env.CLOUDFLARE_ACCESS_KEY_ID;
  process.env.R2_SECRET_ACCESS_KEY ||= process.env.CLOUDFLARE_SECRET_ACCESS_KEY;
  process.env.R2_ACCOUNT_ID ||= process.env.CLOUDFLARE_ACCOUNT_ID;
}

function parseArgs(args: string[]): Options {
  const parsed = new Map<string, string | true>();
  for (const argument of args) {
    if (!argument.startsWith("--")) continue;
    const [key, value] = argument.slice(2).split("=", 2);
    parsed.set(key, value ?? true);
  }
  return {
    apply: parsed.has("apply"),
    concurrency: positiveNumber(parsed.get("concurrency"), defaultConcurrency),
    limit: positiveNumber(parsed.get("limit"), Number.MAX_SAFE_INTEGER),
    maxDurationSeconds: positiveNumber(parsed.get("max-seconds"), 10),
    maxPages: positiveNumber(parsed.get("max-pages"), 100),
    pageDelayMs: Math.max(
      0,
      Number(parsed.get("page-delay-ms") ?? defaultPageDelayMs),
    ),
  };
}

function positiveNumber(value: string | true | undefined, fallback: number) {
  const parsed = typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

void main();
