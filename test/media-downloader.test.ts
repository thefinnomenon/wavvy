import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  canDownloadProvider,
  downloadSourceMedia,
} from "@/server/importers/media-downloader";
import {
  canResolveWithRapidApi,
  resolveRapidApiMedia,
} from "@/server/importers/rapidapi-media";

const fixturePath = path.join(
  process.cwd(),
  "public",
  "media",
  "dev-trim-source.mp4",
);

describe("source media downloader", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = snapshotEnv([
    "RAPIDAPI_KEY",
    "RAPIDAPI_VIDEO_DOWNLOADER_KEY",
    "RAPIDAPI_VIDEO_DOWNLOADER_HOST",
    "RAPIDAPI_YOUTUBE_DOWNLOADER_HOST",
    "RAPIDAPI_YOUTUBE_FALLBACK_DOWNLOADER_HOST",
    "RAPIDAPI_INSTAGRAM_DOWNLOADER_HOST",
    "RAPIDAPI_TIKTOK_DOWNLOADER_HOST",
    "RAPIDAPI_TIKTOK_FALLBACK_DOWNLOADER_HOST",
  ]);

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    restoreEnv(originalEnv);
    await rm(path.join(process.cwd(), ".local", "imports", "test-direct"), {
      force: true,
      recursive: true,
    });
  });

  it("only treats direct media as locally downloadable", () => {
    expect(canDownloadProvider("direct-audio")).toBe(true);
    expect(canDownloadProvider("direct-video")).toBe(true);
    expect(canDownloadProvider("youtube")).toBe(false);
    expect(canDownloadProvider("instagram")).toBe(false);
    expect(canDownloadProvider("tiktok")).toBe(false);
    expect(canDownloadProvider("facebook")).toBe(false);
  });

  it("downloads direct media through fetch for local processing", async () => {
    const fixture = await readFile(fixturePath);

    globalThis.fetch = vi.fn(async () => {
      return new Response(fixture, {
        headers: {
          "content-type": "video/mp4",
        },
      });
    }) as typeof fetch;

    const downloaded = await downloadSourceMedia({
      submissionId: "test-direct/video",
      url: "https://example.com/source.mp4",
    });
    const stats = await stat(downloaded.absolutePath);

    expect(downloaded).toMatchObject({
      provider: "direct-video",
      originalUrl: "https://example.com/source.mp4",
      objectKey: "local/imports/test-direct/video/source.mp4",
      filename: "source.mp4",
      downloader: "fetch",
    });
    expect(stats.size).toBe(fixture.byteLength);
  });

  it("resolves provider media through RapidAPI when configured", async () => {
    process.env.RAPIDAPI_KEY = "test-key";
    process.env.RAPIDAPI_VIDEO_DOWNLOADER_HOST =
      "stale-global-host.example.com";

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));

      expect(requestUrl.hostname).toBe(
        "instagram-downloader-download-instagram-stories-videos4.p.rapidapi.com",
      );
      expect(requestUrl.pathname).toBe("/convert");
      expect(requestUrl.searchParams.get("url")).toBe(
        "https://www.instagram.com/reel/ABC123/",
      );

      return Response.json({
        title: "Funny Reel",
        contents: [
          {
            videos: [
              {
                url: "https://cdn.example.com/reel.mp4",
                metadata: {
                  width: 720,
                  height: 1280,
                },
              },
            ],
          },
        ],
      });
    }) as typeof fetch;

    expect(canResolveWithRapidApi("instagram")).toBe(true);

    const resolved = await resolveRapidApiMedia({
      provider: "instagram",
      url: "https://www.instagram.com/reel/ABC123/",
    });

    expect(resolved).toMatchObject({
      provider: "instagram",
      mediaUrl: "https://cdn.example.com/reel.mp4",
      filename: "reel.mp4",
      title: "Funny Reel",
      downloader: "rapidapi",
      endpoint: "/convert",
      host: "instagram-downloader-download-instagram-stories-videos4.p.rapidapi.com",
    });
  });

  it("uses YouTube Media Downloader for YouTube URLs", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));

      expect(requestUrl.hostname).toBe(
        "youtube-media-downloader.p.rapidapi.com",
      );
      expect(requestUrl.pathname).toBe("/v2/video/details");
      expect(requestUrl.searchParams.get("videoId")).toBe("A3dtwxN3R_M");
      expect(requestUrl.searchParams.get("urlAccess")).toBe("normal");
      expect(requestUrl.searchParams.get("videos")).toBe("auto");
      expect(requestUrl.searchParams.get("audios")).toBe("auto");

      return Response.json({
        title: "Short clip",
        videos: {
          items: [
            {
              url: "https://cdn.example.com/youtube-video-only.mp4",
              mimeType: 'video/mp4; codecs="avc1.4d401f"',
              quality: "720p",
              hasAudio: false,
              hasVideo: true,
              width: 1280,
              height: 720,
            },
            {
              url: "https://cdn.example.com/youtube-source.mp4",
              mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
              quality: "360p",
              hasAudio: true,
              hasVideo: true,
              width: 640,
              height: 360,
              contentLength: "11829048",
            },
            {
              url: "https://cdn.example.com/youtube-large-source.mp4",
              mimeType: 'video/mp4; codecs="avc1.64001F, mp4a.40.2"',
              quality: "720p",
              hasAudio: true,
              hasVideo: true,
              width: 1280,
              height: 720,
              contentLength: "26455880",
            },
          ],
        },
        audios: {
          items: [
            {
              url: "https://cdn.example.com/youtube-audio-only.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              contentLength: "3449447",
            },
          ],
        },
      });
    }) as typeof fetch;

    const resolved = await resolveRapidApiMedia({
      provider: "youtube",
      url: "https://www.youtube.com/shorts/A3dtwxN3R_M",
    });

    expect(resolved).toMatchObject({
      provider: "youtube",
      mediaUrl: "https://cdn.example.com/youtube-source.mp4",
      filename: "youtube-source.mp4",
      contentType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
      sizeBytes: 11829048,
      host: "youtube-media-downloader.p.rapidapi.com",
      endpoint: "/v2/video/details",
    });
  });

  it("does not fall back to silent YouTube video-only streams", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));

      expect(requestUrl.hostname).toBe(
        "youtube-media-downloader.p.rapidapi.com",
      );

      return new Response(
        JSON.stringify({
          errorId: "UnexpectedError",
          reason: "Unexpected error occurred.",
        }),
        {
          status: 403,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;

    await expect(
      resolveRapidApiMedia({
        provider: "youtube",
        url: "https://www.youtube.com/watch?v=YV9I89ndkKY",
      }),
    ).rejects.toThrow("youtube-media-downloader");
  });

  it("rejects YouTube payloads without an audio-video stream", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async () => {
      return Response.json({
        videos: {
          items: [
            {
              url: "https://cdn.example.com/youtube-video-only.mp4",
              mimeType: 'video/mp4; codecs="avc1.4d401f"',
              quality: "480p",
              hasAudio: false,
            },
            {
              url: "https://cdn.example.com/youtube-video-only-360.mp4",
              mimeType: 'video/mp4; codecs="avc1.4d401e"',
              quality: "360p",
              hasAudio: false,
            },
          ],
        },
        audios: {
          items: [
            {
              url: "https://cdn.example.com/youtube-audio-only.m4a",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
            },
          ],
        },
      });
    }) as typeof fetch;

    await expect(
      resolveRapidApiMedia({
        provider: "youtube",
        url: "https://www.youtube.com/watch?v=YV9I89ndkKY",
      }),
    ).rejects.toThrow("downloadable media URL");
  });

  it("falls back to the TikTok-specific API when the primary returns no media", async () => {
    process.env.RAPIDAPI_KEY = "test-key";
    const seenHosts: string[] = [];

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));
      seenHosts.push(requestUrl.hostname);

      if (
        requestUrl.hostname === "social-media-video-downloader.p.rapidapi.com"
      ) {
        return Response.json({ message: "No video available" });
      }

      expect(requestUrl.hostname).toBe(
        "tiktok-downloader-download-tiktok-videos-without-watermark.p.rapidapi.com",
      );
      expect(requestUrl.pathname).toBe("/rich_response/index");
      expect(requestUrl.searchParams.get("url")).toBe(
        "https://www.tiktok.com/@scout2015/video/6718335390845095173",
      );

      return Response.json({
        video: "https://cdn.example.com/tiktok-source.mp4",
      });
    }) as typeof fetch;

    const resolved = await resolveRapidApiMedia({
      provider: "tiktok",
      url: "https://www.tiktok.com/@scout2015/video/6718335390845095173",
    });

    expect(seenHosts).toEqual([
      "social-media-video-downloader.p.rapidapi.com",
      "tiktok-downloader-download-tiktok-videos-without-watermark.p.rapidapi.com",
    ]);
    expect(resolved).toMatchObject({
      provider: "tiktok",
      mediaUrl: "https://cdn.example.com/tiktok-source.mp4",
      filename: "tiktok-source.mp4",
      host: "tiktok-downloader-download-tiktok-videos-without-watermark.p.rapidapi.com",
      endpoint: "/rich_response/index",
    });
  });

  it("does not resolve provider media without RapidAPI configuration", () => {
    delete process.env.RAPIDAPI_KEY;
    delete process.env.RAPIDAPI_VIDEO_DOWNLOADER_KEY;

    expect(canResolveWithRapidApi("instagram")).toBe(false);
  });
});

function snapshotEnv(keys: string[]) {
  return Object.fromEntries(keys.map((key) => [key, process.env[key]]));
}

function restoreEnv(snapshot: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === undefined) {
      delete process.env[key];
      continue;
    }

    process.env[key] = value;
  }
}
