import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  buildYtDlpArgs,
  canDownloadProvider,
  downloadSourceMedia,
  mobilePlayableFormat,
  supportedYtDlpProviders,
} from "@/server/importers/media-downloader";

const fixturePath = path.join(
  process.cwd(),
  "public",
  "media",
  "dev-trim-source.mp4",
);
const supportedUrls = {
  youtube: "https://www.youtube.com/watch?v=cjONzZPJONc",
  tiktok: "https://www.tiktok.com/@wavvy/video/1234567890123456789",
  facebook: "https://www.facebook.com/watch/?v=1234567890123456",
  twitter: "https://x.com/wavvy/status/1234567890123456789",
  instagram: "https://www.instagram.com/reel/ABC123/",
} as const;

describe("source media downloader", () => {
  let tempDir = "";
  let fakeYtDlpPath = "";
  let fakeYtDlpLogPath = "";
  let previousYtDlpPath: string | undefined;
  let previousFakeLogPath: string | undefined;
  let previousYoutubeCookiesPath: string | undefined;
  let previousGenericCookiesPath: string | undefined;
  let previousProxy: string | undefined;
  let previousUserAgent: string | undefined;

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "wavvy-ytdlp-test-"));
    fakeYtDlpPath = path.join(tempDir, "fake-yt-dlp.js");
    fakeYtDlpLogPath = path.join(tempDir, "yt-dlp-args.jsonl");
    previousYtDlpPath = process.env.YTDLP_PATH;
    previousFakeLogPath = process.env.WAVVY_FAKE_YTDLP_LOG;
    previousYoutubeCookiesPath = process.env.YTDLP_YOUTUBE_COOKIES_PATH;
    previousGenericCookiesPath = process.env.YTDLP_COOKIES_PATH;
    previousProxy = process.env.YTDLP_PROXY;
    previousUserAgent = process.env.YTDLP_USER_AGENT;

    await writeFile(
      fakeYtDlpPath,
      [
        "#!/usr/bin/env node",
        "const { copyFileSync, mkdirSync, appendFileSync } = require('node:fs');",
        "const path = require('node:path');",
        `const fixturePath = ${JSON.stringify(fixturePath)};`,
        "const args = process.argv.slice(2);",
        "const outputDir = args[args.indexOf('--paths') + 1];",
        "const outputPath = path.join(outputDir, 'source.mp4');",
        "mkdirSync(outputDir, { recursive: true });",
        "copyFileSync(fixturePath, outputPath);",
        "if (process.env.WAVVY_FAKE_YTDLP_LOG) {",
        "  appendFileSync(process.env.WAVVY_FAKE_YTDLP_LOG, JSON.stringify(args) + '\\n');",
        "}",
        "console.log('Fixture Test Video');",
        "console.log(outputPath);",
      ].join("\n"),
    );
    await chmod(fakeYtDlpPath, 0o755);

    process.env.YTDLP_PATH = fakeYtDlpPath;
    process.env.WAVVY_FAKE_YTDLP_LOG = fakeYtDlpLogPath;
  });

  afterAll(async () => {
    if (previousYtDlpPath === undefined) {
      delete process.env.YTDLP_PATH;
    } else {
      process.env.YTDLP_PATH = previousYtDlpPath;
    }

    if (previousFakeLogPath === undefined) {
      delete process.env.WAVVY_FAKE_YTDLP_LOG;
    } else {
      process.env.WAVVY_FAKE_YTDLP_LOG = previousFakeLogPath;
    }

    restoreEnv("YTDLP_YOUTUBE_COOKIES_PATH", previousYoutubeCookiesPath);
    restoreEnv("YTDLP_COOKIES_PATH", previousGenericCookiesPath);
    restoreEnv("YTDLP_PROXY", previousProxy);
    restoreEnv("YTDLP_USER_AGENT", previousUserAgent);

    await rm(tempDir, { force: true, recursive: true });
    await rm(path.join(process.cwd(), ".local", "imports", "test-ytdlp"), {
      force: true,
      recursive: true,
    });
  });

  it("keeps yt-dlp downloads mobile-playable and below source display needs", () => {
    const args = buildYtDlpArgs("https://www.youtube.com/watch?v=test", "/tmp");

    expect(args).toContain("--merge-output-format");
    expect(args).toContain("--remux-video");
    expect(args).toContain("--format");
    expect(args).toContain(mobilePlayableFormat);
    expect(args).toContain("--js-runtimes");
    expect(args).toContain("node");
    expect(args).toContain("--retries");
    expect(args).toContain("--fragment-retries");
    expect(args).toContain("--socket-timeout");
    expect(mobilePlayableFormat).toContain("vcodec^=avc1");
    expect(mobilePlayableFormat).toContain("height<=720");
  });

  it("adds provider cookies and optional network controls to yt-dlp", () => {
    process.env.YTDLP_YOUTUBE_COOKIES_PATH = "/secrets/youtube-cookies.txt";
    process.env.YTDLP_COOKIES_PATH = "/secrets/generic-cookies.txt";
    process.env.YTDLP_PROXY = "http://proxy.example:8080";
    process.env.YTDLP_USER_AGENT = "WavvyDownloader/1.0";

    const youtubeArgs = buildYtDlpArgs(
      "https://www.youtube.com/watch?v=test",
      "/tmp",
    );
    const instagramArgs = buildYtDlpArgs(
      "https://www.instagram.com/reel/ABC123/",
      "/tmp",
    );

    expect(youtubeArgs).toContain("--cookies");
    expect(youtubeArgs).toContain("/secrets/youtube-cookies.txt");
    expect(youtubeArgs).toContain("--proxy");
    expect(youtubeArgs).toContain("http://proxy.example:8080");
    expect(youtubeArgs).toContain("--user-agent");
    expect(youtubeArgs).toContain("WavvyDownloader/1.0");
    expect(instagramArgs).toContain("/secrets/generic-cookies.txt");
  });

  it.each(supportedYtDlpProviders)(
    "downloads %s URLs through yt-dlp",
    async (provider) => {
      expect(canDownloadProvider(provider)).toBe(true);

      const downloaded = await downloadSourceMedia({
        submissionId: `test-ytdlp/${provider}`,
        url: supportedUrls[provider],
      });
      const fixtureStats = await stat(fixturePath);
      const downloadedStats = await stat(downloaded.absolutePath);
      const loggedCalls = (await readFile(fakeYtDlpLogPath, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as string[]);
      const lastCall = loggedCalls.at(-1) ?? [];

      expect(downloaded).toMatchObject({
        provider,
        originalUrl: supportedUrls[provider],
        objectKey: `local/imports/test-ytdlp/${provider}/source.mp4`,
        filename: "source.mp4",
        title: "Fixture Test Video",
        downloader: "yt-dlp",
      });
      expect(downloadedStats.size).toBe(fixtureStats.size);
      expect(lastCall).toContain("--format");
      expect(lastCall).toContain(mobilePlayableFormat);
      expect(lastCall).toContain("before_dl:%(title)s");
      expect(lastCall).toContain("after_move:%(filepath)s");
      expect(lastCall).toContain(supportedUrls[provider]);
    },
  );
});

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
    return;
  }

  process.env[key] = value;
}
