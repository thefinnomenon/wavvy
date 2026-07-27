import { access, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

import { localDataDir } from "@/lib/local-data-dir";
import type { MediaProvider } from "@/lib/media/source-adapters";
import { detectMediaProvider } from "@/lib/media/source-adapters";
import { storeLocalDownloadedMedia } from "@/server/uploads/local-upload-storage";

export type DownloadedSourceMedia = {
  provider: MediaProvider;
  originalUrl: string;
  objectKey: string;
  absolutePath: string;
  filename: string;
  title?: string;
  contentType?: string;
  sizeBytes: number;
  downloader: "fetch" | "yt-dlp";
};

export const supportedYtDlpProviders = [
  "youtube",
  "tiktok",
  "facebook",
  "twitter",
  "instagram",
] as const satisfies readonly MediaProvider[];

const ytdlpProviders = new Set<MediaProvider>(supportedYtDlpProviders);
const maxDownloadHeight = 720;
const ytdlpProviderEnvPrefix = {
  youtube: "YOUTUBE",
  tiktok: "TIKTOK",
  facebook: "FACEBOOK",
  twitter: "X",
  instagram: "INSTAGRAM",
} as const satisfies Record<(typeof supportedYtDlpProviders)[number], string>;
export const mobilePlayableFormat =
  `bv*[ext=mp4][vcodec^=avc1][height<=${maxDownloadHeight}]+ba[ext=m4a]/` +
  `b[ext=mp4][vcodec^=avc1][height<=${maxDownloadHeight}]/` +
  `bv*[vcodec^=avc1][height<=${maxDownloadHeight}]+ba/` +
  `b[height<=${maxDownloadHeight}]/b`;

export function canDownloadProvider(provider: MediaProvider) {
  return (
    provider === "direct-audio" ||
    provider === "direct-video" ||
    ytdlpProviders.has(provider)
  );
}

export async function downloadSourceMedia(input: {
  submissionId: string;
  url: string;
}) {
  const provider = detectMediaProvider(input.url);

  if (provider === "direct-audio" || provider === "direct-video") {
    return downloadDirectMedia({
      ...input,
      provider,
    });
  }

  if (ytdlpProviders.has(provider)) {
    return downloadWithYtDlp({
      ...input,
      provider,
    });
  }

  throw new Error(`No downloader is available for ${provider} URLs.`);
}

async function downloadDirectMedia(input: {
  submissionId: string;
  url: string;
  provider: MediaProvider;
}): Promise<DownloadedSourceMedia> {
  const response = await fetch(input.url);

  if (!response.ok) {
    throw new Error(`Direct media download failed: HTTP ${response.status}.`);
  }

  const contentType = response.headers.get("content-type") ?? undefined;
  const body = new Uint8Array(await response.arrayBuffer());
  const filename = filenameFromUrl(input.url, contentType);
  const stored = await storeLocalDownloadedMedia({
    submissionId: input.submissionId,
    filename,
    body,
  });

  return {
    provider: input.provider,
    originalUrl: input.url,
    objectKey: stored.objectKey,
    absolutePath: stored.absolutePath,
    filename,
    title: titleFromFilename(filename),
    contentType,
    sizeBytes: body.byteLength,
    downloader: "fetch",
  };
}

async function downloadWithYtDlp(input: {
  submissionId: string;
  url: string;
  provider: MediaProvider;
}): Promise<DownloadedSourceMedia> {
  const binary = await findYtDlpBinary();
  const outputDir = localDataDir("imports", input.submissionId);

  await mkdir(outputDir, { recursive: true });

  const result = await runYtDlp(
    binary,
    buildYtDlpArgs(input.url, outputDir, input.provider),
  );
  const downloadedPath = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1);
  const title = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(0);

  if (!downloadedPath) {
    throw new Error("yt-dlp completed without reporting an output file.");
  }

  const stats = await stat(downloadedPath);
  const filename = path.basename(downloadedPath);

  return {
    provider: input.provider,
    originalUrl: input.url,
    objectKey: `local/imports/${input.submissionId}/${filename}`,
    absolutePath: downloadedPath,
    filename,
    title:
      title && title !== downloadedPath ? title : titleFromFilename(filename),
    sizeBytes: stats.size,
    downloader: "yt-dlp",
  };
}

export function buildYtDlpArgs(
  url: string,
  outputDir: string,
  provider: MediaProvider = detectMediaProvider(url),
) {
  const args = [
    "--no-playlist",
    "--no-part",
    "--no-progress",
    "--no-call-home",
    "--restrict-filenames",
    "--merge-output-format",
    "mp4",
    "--remux-video",
    "mp4",
    "--format",
    mobilePlayableFormat,
    "--js-runtimes",
    "node",
    "--retries",
    "3",
    "--fragment-retries",
    "3",
    "--retry-sleep",
    "exp=1:8",
    "--socket-timeout",
    "30",
    "--paths",
    outputDir,
    "--output",
    "source.%(ext)s",
    "--print",
    "before_dl:%(title)s",
    "--print",
    "after_move:%(filepath)s",
  ];

  const cookiePath = getYtDlpCookiePath(provider);

  if (cookiePath) {
    args.push("--cookies", cookiePath);
  }

  const proxy = process.env.YTDLP_PROXY;

  if (proxy) {
    args.push("--proxy", proxy);
  }

  const userAgent = process.env.YTDLP_USER_AGENT;

  if (userAgent) {
    args.push("--user-agent", userAgent);
  }

  args.push(url);

  return args;
}

async function findYtDlpBinary() {
  const candidates = [
    process.env.YTDLP_PATH,
    "yt-dlp",
    "/opt/homebrew/bin/yt-dlp",
    "/usr/local/bin/yt-dlp",
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    if (candidate.includes("/")) {
      try {
        await access(candidate);
        return candidate;
      } catch {
        continue;
      }
    }

    return candidate;
  }

  throw new Error(
    "yt-dlp is required for YouTube, TikTok, Facebook, Twitter/X, and Instagram downloads. Install it with `brew install yt-dlp` or set YTDLP_PATH.",
  );
}

function runYtDlp(binary: string, args: string[]) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
      },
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
      reject(
        new Error(
          error.message.includes("ENOENT")
            ? "yt-dlp is not installed. Install it with `brew install yt-dlp` or set YTDLP_PATH."
            : error.message,
        ),
      );
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(new Error(formatYtDlpFailure(stderr || stdout)));
    });
  });
}

function formatYtDlpFailure(output: string) {
  if (isYtDlpAuthFailure(output)) {
    return [
      "yt-dlp download failed because the provider blocked anonymous automated access.",
      "Add a provider cookies file with YTDLP_<PROVIDER>_COOKIES_PATH, or upload the source file directly.",
      compactYtDlpOutput(output),
    ]
      .filter(Boolean)
      .join(" ");
  }

  if (/Unsupported URL|No suitable extractor/i.test(output)) {
    return `yt-dlp does not support this URL. ${compactYtDlpOutput(output)}`;
  }

  return compactYtDlpOutput(output)
    ? `yt-dlp download failed: ${compactYtDlpOutput(output)}`
    : "yt-dlp download failed.";
}

function compactYtDlpOutput(output: string) {
  const compact = output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-6)
    .join(" ");

  return compact;
}

function isYtDlpAuthFailure(output: string) {
  return [
    /sign in/i,
    /login/i,
    /cookies/i,
    /captcha/i,
    /bot/i,
    /confirm you.?re not a bot/i,
    /authentication/i,
    /private video/i,
  ].some((pattern) => pattern.test(output));
}

function getYtDlpCookiePath(provider: MediaProvider) {
  if (!ytdlpProviders.has(provider)) {
    return process.env.YTDLP_COOKIES_PATH;
  }

  const prefix =
    ytdlpProviderEnvPrefix[
      provider as (typeof supportedYtDlpProviders)[number]
    ];

  return (
    process.env[`YTDLP_${prefix}_COOKIES_PATH`] ??
    process.env.YTDLP_COOKIES_PATH
  );
}

function filenameFromUrl(url: string, contentType?: string) {
  const parsed = new URL(url);
  const pathnameName = path.basename(parsed.pathname);

  if (pathnameName && pathnameName.includes(".")) {
    return pathnameName;
  }

  return `source${extensionForContentType(contentType)}`;
}

function titleFromFilename(filename: string) {
  const withoutExtension = filename.replace(/\.[^.]+$/, "");
  const words = withoutExtension
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return words || undefined;
}

function extensionForContentType(contentType?: string) {
  if (!contentType) {
    return ".bin";
  }

  if (contentType.includes("audio/mpeg")) {
    return ".mp3";
  }

  if (contentType.includes("audio/mp4")) {
    return ".m4a";
  }

  if (contentType.includes("video/mp4")) {
    return ".mp4";
  }

  if (contentType.includes("video/quicktime")) {
    return ".mov";
  }

  if (contentType.includes("video/webm")) {
    return ".webm";
  }

  return ".bin";
}
