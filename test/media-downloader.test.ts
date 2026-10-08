import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  canDownloadProvider,
  downloadSourceMedia,
} from "@/server/importers/media-downloader";
import {
  canResolveWithRapidApi,
  canResolveWithProviderApi,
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
    "VIDEO_DOWNLOAD_API_KEY",
    "SAVENOW_API_KEY",
    "SAVENOW_YOUTUBE_FORMAT",
    "SAVENOW_POLL_INTERVAL_MS",
    "RAPIDAPI_INSTAGRAM_DOWNLOADER_HOST",
    "RAPIDAPI_TIKTOK_DOWNLOADER_HOST",
    "RAPIDAPI_TIKTOK_FALLBACK_DOWNLOADER_HOST",
    "RAPIDAPI_FACEBOOK_DOWNLOADER_HOST",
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
        "social-media-video-downloader.p.rapidapi.com",
      );
      expect(requestUrl.pathname).toBe("/instagram/v3/media/post/details");
      expect(requestUrl.searchParams.get("shortcode")).toBe("ABC123");

      return Response.json({
        title: "Funny Reel",
        caption: "Funny Reel #No #Laughing #No",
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
      tags: [],
      downloader: "rapidapi",
      endpoint: "/instagram/v3/media/post/details",
      host: "social-media-video-downloader.p.rapidapi.com",
    });
  });

  it("uses Instagram caption metadata for the title but ignores its tags", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));

      expect(requestUrl.hostname).toBe(
        "social-media-video-downloader.p.rapidapi.com",
      );
      expect(requestUrl.pathname).toBe("/instagram/v3/media/post/details");
      expect(requestUrl.searchParams.get("shortcode")).toBe("DbRjqdjDht7");

      return Response.json({
        metadata: {
          title:
            "Anthropic has a fix for the most useless sentence in AI: the model doesn't follow instructions. #ai #anthropic #claude #evals #aiengineering",
        },
        links: [
          "https://www.instagram.com/explore/tags/ai/",
          "https://www.instagram.com/explore/tags/anthropic/",
          "https://www.instagram.com/explore/tags/claude/",
          "https://www.instagram.com/explore/tags/evals/",
          "https://www.instagram.com/explore/tags/aiengineering/",
        ],
        contents: [
          {
            audios: [
              {
                url: "https://cdn.example.com/anthropic-audio.mp4",
                mimeType: "audio/mp4",
              },
            ],
            videos: [
              {
                url: "https://cdn.example.com/anthropic.mp4",
                mimeType: "video/mp4",
              },
            ],
          },
        ],
      });
    }) as typeof fetch;

    const resolved = await resolveRapidApiMedia({
      provider: "instagram",
      url: "https://www.instagram.com/reels/DbRjqdjDht7/",
    });

    expect(resolved).toMatchObject({
      provider: "instagram",
      mediaUrl: "https://cdn.example.com/anthropic.mp4",
      title: "Anthropic has a fix",
      tags: [],
    });
  });

  it("resolves YouTube media through SaveNow when configured", async () => {
    delete process.env.RAPIDAPI_KEY;
    delete process.env.RAPIDAPI_VIDEO_DOWNLOADER_KEY;
    process.env.VIDEO_DOWNLOAD_API_KEY = "test-savenow-key";

    expect(canResolveWithRapidApi("youtube")).toBe(false);
    expect(canResolveWithProviderApi("youtube")).toBe(true);

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));

      if (requestUrl.pathname === "/ajax/download.php") {
        expect(requestUrl.hostname).toBe("p.savenow.to");
        expect(requestUrl.searchParams.get("url")).toBe(
          "https://www.youtube.com/watch?v=YV9I89ndkKY",
        );
        expect(requestUrl.searchParams.get("format")).toBe("360");
        expect(requestUrl.searchParams.get("apikey")).toBe("test-savenow-key");
        expect(requestUrl.searchParams.get("no_merge")).toBe("0");

        return Response.json({
          id: "job-1",
          title: "YouTube source title",
        });
      }

      expect(requestUrl.pathname).toBe("/ajax/progress.php");
      expect(requestUrl.searchParams.get("id")).toBe("job-1");

      return Response.json({
        success: 1,
        progress: 1000,
        download_url: "https://cdn.savenow.example.com/source-360.mp4",
      });
    }) as typeof fetch;

    const resolved = await resolveRapidApiMedia({
      provider: "youtube",
      url: "https://www.youtube.com/watch?v=YV9I89ndkKY",
    });

    expect(resolved).toMatchObject({
      provider: "youtube",
      mediaUrl: "https://cdn.savenow.example.com/source-360.mp4",
      filename: "source-360.mp4",
      title: "YouTube source title",
      downloader: "savenow",
      host: "p.savenow.to",
      endpoint: "/ajax/download.php",
    });
  });

  it("ignores download-page links and waits through unsuccessful pending progress", async () => {
    process.env.VIDEO_DOWNLOAD_API_KEY = "test-key";
    process.env.SAVENOW_POLL_INTERVAL_MS = "1";
    let polls = 0;
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/ajax/download.php")
        return Response.json({
          success: true,
          id: "job-2",
          download: "https://ads.example.com/download",
          content: "<a href='https://ads.example.com/download'>Download</a>",
        });
      expect(url.pathname).toBe("/ajax/progress.php");
      polls++;
      if (polls === 1)
        return Response.json({
          progress: 500,
          success: 0,
          download_url: "https://cdn.example.com/not-ready.mp4",
        });
      return Response.json({
        progress: 1000,
        success: true,
        download_url: "https://cdn.example.com/ready.mp4",
      });
    });
    const result = await resolveRapidApiMedia({
      provider: "youtube",
      url: "https://youtu.be/test",
    });
    expect(result.mediaUrl).toBe("https://cdn.example.com/ready.mp4");
    expect(polls).toBe(2);
  });

  it.each([
    {
      progress: 1000,
      success: 0,
      download_url: "https://cdn.example.com/failed.mp4",
      text: "Video unavailable",
    },
    {
      progress: 1000,
      success: 1,
      download_url: null,
      message: "No media output",
    },
    { progress: 1000, success: 1, download_url: "javascript:alert(1)" },
  ])(
    "rejects a terminal response without a confirmed HTTP media URL: %j",
    async (progress) => {
      process.env.VIDEO_DOWNLOAD_API_KEY = "test-key";
      globalThis.fetch = vi.fn(async (input) =>
        new URL(String(input)).pathname === "/ajax/download.php"
          ? Response.json({ success: true, id: "job-3" })
          : Response.json(progress),
      );
      await expect(
        resolveRapidApiMedia({
          provider: "youtube",
          url: "https://youtu.be/test",
        }),
      ).rejects.toThrow("SaveNow download failed:");
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    },
  );

  it("rejects redirected API responses and does not expose response bodies", async () => {
    process.env.VIDEO_DOWNLOAD_API_KEY = "test-secret-key";
    globalThis.fetch = vi.fn(
      async () =>
        new Response("test-secret-key", {
          status: 302,
          headers: { location: "https://ads.example.com" },
        }),
    );
    await expect(
      resolveRapidApiMedia({
        provider: "youtube",
        url: "https://youtu.be/test",
      }),
    ).rejects.toThrow("SaveNow download request failed: HTTP 302.");
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("uses Social Media Video Downloader for Facebook URLs", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async (input) => {
      const requestUrl = new URL(String(input));

      expect(requestUrl.hostname).toBe(
        "social-media-video-downloader.p.rapidapi.com",
      );
      expect(requestUrl.pathname).toBe("/facebook/v3/post/details");
      expect(requestUrl.searchParams.get("url")).toBe(
        "https://www.facebook.com/watch/?v=123",
      );

      return Response.json({
        title: "Facebook clip",
        description: "This one got me #Wow #Angry",
        video: "https://cdn.example.com/facebook-source.mp4",
      });
    }) as typeof fetch;

    expect(canResolveWithRapidApi("facebook")).toBe(true);

    const resolved = await resolveRapidApiMedia({
      provider: "facebook",
      url: "https://www.facebook.com/watch/?v=123",
    });

    expect(resolved).toMatchObject({
      provider: "facebook",
      mediaUrl: "https://cdn.example.com/facebook-source.mp4",
      filename: "facebook-source.mp4",
      title: "Facebook clip",
      tags: [],
      host: "social-media-video-downloader.p.rapidapi.com",
      endpoint: "/facebook/v3/post/details",
    });
  });

  it("uses a cleaned caption as title when no title is returned", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async () => {
      return Response.json({
        caption: "first line says it all #Funny\nsecond line",
        hashtags: [{ name: "Reaction" }, { name: "#Funny" }],
        video: "https://cdn.example.com/tiktok-source.mp4",
      });
    }) as typeof fetch;

    const resolved = await resolveRapidApiMedia({
      provider: "tiktok",
      url: "https://www.tiktok.com/@scout2015/video/6718335390845095173",
    });

    expect(resolved).toMatchObject({
      provider: "tiktok",
      title: "first line says it all",
      tags: [],
    });
  });

  it("ignores TikTok caption URLs when choosing preview media", async () => {
    process.env.RAPIDAPI_KEY = "test-key";

    globalThis.fetch = vi.fn(async () => {
      return Response.json({
        contents: [
          {
            audios: [
              {
                url: "https://v16m.tiktokcdn-us.com/audio/video/tos/source",
                mimeType: "audio/mp4",
              },
            ],
            videos: [
              {
                url: "https://edge-api-v3.smvd.xyz/rproxy/video-source",
                mimeType: "video/mp4",
              },
            ],
          },
        ],
        metadata: {
          additionalData: {
            video: {
              claInfo: {
                captionInfos: [
                  {
                    url: "https://v16m-webapp.tiktokcdn-us.com/captions/video-path/?format=webvtt",
                  },
                ],
              },
              subtitleInfos: [
                {
                  Url: "https://www.tiktok.com/aweme/v1/play/?format=webvtt",
                },
              ],
            },
          },
        },
      });
    }) as typeof fetch;

    const resolved = await resolveRapidApiMedia({
      provider: "tiktok",
      url: "https://www.tiktok.com/@courtroomside/video/7586765631983242516",
    });

    expect(resolved).toMatchObject({
      provider: "tiktok",
      mediaUrl: "https://edge-api-v3.smvd.xyz/rproxy/video-source",
      contentType: "video/mp4",
    });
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
    delete process.env.VIDEO_DOWNLOAD_API_KEY;
    delete process.env.SAVENOW_API_KEY;

    expect(canResolveWithRapidApi("instagram")).toBe(false);
    expect(canResolveWithProviderApi("youtube")).toBe(false);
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
