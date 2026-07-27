import { existsSync, readFileSync } from "node:fs";
import { access, rm, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  downloadSourceMedia,
  supportedYtDlpProviders,
} from "@/server/importers/media-downloader";

loadDotEnv();

const runLiveDownloads = process.env.WAVVY_RUN_LIVE_DOWNLOAD_TESTS === "1";
const liveUrls: Record<(typeof supportedYtDlpProviders)[number], string> = {
  youtube: process.env.WAVVY_LIVE_YOUTUBE_URL ?? "",
  tiktok: process.env.WAVVY_LIVE_TIKTOK_URL ?? "",
  facebook: process.env.WAVVY_LIVE_FACEBOOK_URL ?? "",
  twitter:
    process.env.WAVVY_LIVE_X_URL ?? process.env.WAVVY_LIVE_TWITTER_URL ?? "",
  instagram: process.env.WAVVY_LIVE_INSTAGRAM_URL ?? "",
};
const missingUrls = supportedYtDlpProviders.filter(
  (provider) => !liveUrls[provider],
);

describe.skipIf(!runLiveDownloads)("live yt-dlp source downloads", () => {
  beforeAll(async () => {
    await rm(path.join(process.cwd(), ".local", "imports", "live-ytdlp"), {
      force: true,
      recursive: true,
    });
  });

  afterAll(async () => {
    await rm(path.join(process.cwd(), ".local", "imports", "live-ytdlp"), {
      force: true,
      recursive: true,
    });
  });

  it("has a configured public URL for every supported yt-dlp provider", () => {
    expect(
      missingUrls,
      [
        "Set live download URLs before running this suite:",
        "WAVVY_LIVE_YOUTUBE_URL",
        "WAVVY_LIVE_TIKTOK_URL",
        "WAVVY_LIVE_FACEBOOK_URL",
        "WAVVY_LIVE_X_URL or WAVVY_LIVE_TWITTER_URL",
        "WAVVY_LIVE_INSTAGRAM_URL",
      ].join("\n"),
    ).toEqual([]);
  });

  for (const provider of supportedYtDlpProviders) {
    it.skipIf(missingUrls.includes(provider))(
      `downloads and probes ${provider} media from the live platform`,
      { timeout: 300_000 },
      async () => {
        const url = liveUrls[provider];

        const downloaded = await downloadSourceMedia({
          submissionId: `live-ytdlp/${provider}`,
          url,
        });
        const stats = await stat(downloaded.absolutePath);
        const probe = await ffprobe(downloaded.absolutePath);

        expect(downloaded).toMatchObject({
          provider,
          originalUrl: url,
          filename: "source.mp4",
          downloader: "yt-dlp",
        });
        expect(downloaded.objectKey).toBe(
          `local/imports/live-ytdlp/${provider}/source.mp4`,
        );
        expect(stats.size).toBeGreaterThan(10_000);
        expect(probe.format.duration).toBeGreaterThan(0);
        expect(probe.video.codec_name).toBeTruthy();
        expect(probe.audio?.codec_name ?? "").toMatch(
          /^(aac|mp3|opus|vorbis)?$/,
        );
      },
    );
  }
});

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
  const parsed = JSON.parse(result.stdout) as {
    format?: {
      duration?: string;
    };
    streams?: Array<{
      codec_name?: string;
      codec_type?: string;
      width?: number;
      height?: number;
    }>;
  };
  const video = parsed.streams?.find((stream) => stream.codec_type === "video");
  const audio = parsed.streams?.find((stream) => stream.codec_type === "audio");

  if (!video) {
    throw new Error(`ffprobe found no video stream in ${filePath}.`);
  }

  return {
    format: {
      duration: Number(parsed.format?.duration ?? 0),
    },
    video,
    audio,
  };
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

function loadDotEnv() {
  if (!existsSync(".env")) {
    return;
  }

  const contents = readFileSync(".env", "utf8");

  for (const line of contents.split("\n")) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);

    if (!match) {
      continue;
    }

    const [, key, rawValue] = match;

    if (process.env[key] !== undefined) {
      continue;
    }

    process.env[key] = unquote(rawValue.trim());
  }
}

function unquote(value: string) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}
