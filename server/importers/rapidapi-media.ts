import path from "node:path";
import type { Prisma } from "@prisma/client";

import type { MediaProvider } from "@/lib/media/source-adapters";

const defaultTimeoutMs = 45_000;
const socialMediaDownloaderHost =
  "social-media-video-downloader.p.rapidapi.com";
const youtubeMediaDownloaderHost = "youtube-media-downloader.p.rapidapi.com";
const instagramDownloaderHost =
  "instagram-downloader-download-instagram-stories-videos4.p.rapidapi.com";
const tiktokFallbackDownloaderHost =
  "tiktok-downloader-download-tiktok-videos-without-watermark.p.rapidapi.com";

export type RapidApiResolvedMedia = {
  provider: MediaProvider;
  originalUrl: string;
  mediaUrl: string;
  filename: string;
  title?: string;
  contentType?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  downloader: "rapidapi";
  host: string;
  endpoint: string;
  payload: unknown;
};

export function canResolveWithRapidApi(provider: MediaProvider) {
  return (
    Boolean(rapidApiKey()) &&
    ["youtube", "instagram", "tiktok", "facebook"].includes(provider)
  );
}

export async function resolveRapidApiMedia(input: {
  provider: MediaProvider;
  url: string;
}): Promise<RapidApiResolvedMedia> {
  for await (const resolved of resolveRapidApiMediaCandidates(input)) {
    return resolved;
  }

  throw new Error("RapidAPI media resolution failed.");
}

export async function* resolveRapidApiMediaCandidates(input: {
  provider: MediaProvider;
  url: string;
}): AsyncGenerator<RapidApiResolvedMedia> {
  if (!canResolveWithRapidApi(input.provider)) {
    throw new Error(`RapidAPI is not configured for ${input.provider}.`);
  }

  const requests = buildRapidApiRequests(input.provider, input.url);
  const errors: string[] = [];
  let hasCandidate = false;

  for (const request of requests) {
    try {
      const payload = await requestRapidApiJson(request);
      const mediaUrl = bestMediaUrl(payload);

      if (!mediaUrl) {
        errors.push(`${request.id} did not return a downloadable media URL.`);
        continue;
      }

      const title = bestString(payload, ["title", "caption", "description"]);
      const contentType =
        bestString(payload, ["mimeType", "mime_type", "contentType"]) ??
        contentTypeForUrl(mediaUrl);

      hasCandidate = true;

      yield {
        provider: input.provider,
        originalUrl: input.url,
        mediaUrl,
        filename: filenameForMediaUrl(mediaUrl, input.provider, contentType),
        title: title ? cleanTitle(title) : undefined,
        contentType,
        sizeBytes: bestNumber(payload, ["size", "sizeBytes", "filesize"]),
        durationSeconds: bestNumber(payload, [
          "duration",
          "durationSeconds",
          "duration_sec",
        ]),
        downloader: "rapidapi",
        host: request.host,
        endpoint: request.endpoint,
        payload,
      };
    } catch (error) {
      errors.push(
        error instanceof Error
          ? `${request.id}: ${error.message}`
          : `${request.id}: Unknown RapidAPI failure.`,
      );
    }
  }

  if (!hasCandidate) {
    throw new Error(errors.join(" ") || "RapidAPI media resolution failed.");
  }
}

export function rapidApiMetadata(input: RapidApiResolvedMedia) {
  return {
    downloader: input.downloader,
    rapidApi: {
      host: input.host,
      endpoint: input.endpoint,
      mediaUrl: input.mediaUrl,
      filename: input.filename,
      contentType: input.contentType,
      title: input.title,
      sizeBytes: input.sizeBytes,
      durationSeconds: input.durationSeconds,
    },
  } satisfies Prisma.InputJsonObject;
}

export function remoteMediaUrlFromMetadata(
  metadata: Prisma.JsonValue | null | undefined,
) {
  const root = jsonObject(metadata);
  const rapidApi = jsonObject(root.rapidApi);
  const mediaUrl = rapidApi.mediaUrl;

  return typeof mediaUrl === "string" && mediaUrl ? mediaUrl : null;
}

function buildRapidApiRequests(provider: MediaProvider, sourceUrl: string) {
  const primary = buildRapidApiRequest({
    provider,
    sourceUrl,
    profile: defaultRequestForProvider(provider, sourceUrl),
  });

  if (provider === "youtube") {
    return [
      primary,
      buildRapidApiRequest({
        provider,
        sourceUrl,
        profile: youtubeSocialMediaRequest(sourceUrl),
        envPrefix: "RAPIDAPI_YOUTUBE_FALLBACK_DOWNLOADER",
      }),
    ];
  }

  if (provider !== "tiktok") {
    return [primary];
  }

  return [
    primary,
    buildRapidApiRequest({
      provider,
      sourceUrl,
      profile: tiktokFallbackRequest(sourceUrl),
      envPrefix: "RAPIDAPI_TIKTOK_FALLBACK_DOWNLOADER",
    }),
  ];
}

function buildRapidApiRequest(input: {
  provider: MediaProvider;
  sourceUrl: string;
  profile: RapidApiRequestProfile;
  envPrefix?: string;
}) {
  const providerEnv = providerEnvName(input.provider);
  const envPrefix = input.envPrefix ?? `RAPIDAPI_${providerEnv}_DOWNLOADER`;
  const host = process.env[`${envPrefix}_HOST`] ?? input.profile.host;
  const baseUrl = process.env[`${envPrefix}_BASE_URL`] ?? `https://${host}`;
  const method = process.env[`${envPrefix}_METHOD`] ?? input.profile.method;
  const endpoint =
    process.env[`${envPrefix}_ENDPOINT`] ?? input.profile.endpoint;
  const url = new URL(endpoint, baseUrl);
  const query = input.profile.query;

  for (const [key, value] of Object.entries(query)) {
    if (value) {
      url.searchParams.set(key, value);
    }
  }

  return {
    id: input.profile.id,
    host,
    endpoint,
    method,
    url,
    body:
      method.toUpperCase() === "GET"
        ? undefined
        : JSON.stringify({ url: input.sourceUrl }),
  };
}

type RapidApiRequestProfile = {
  id: string;
  host: string;
  method: "GET" | "POST";
  endpoint: string;
  query: Record<string, string>;
};

function defaultRequestForProvider(
  provider: MediaProvider,
  sourceUrl: string,
): RapidApiRequestProfile {
  if (provider === "youtube") {
    return {
      id: "youtube-media-downloader",
      host: youtubeMediaDownloaderHost,
      method: "GET",
      endpoint: "/v2/video/details",
      query: {
        videoId: youtubeVideoId(sourceUrl),
        urlAccess: process.env.RAPIDAPI_YOUTUBE_URL_ACCESS ?? "normal",
        videos: process.env.RAPIDAPI_YOUTUBE_VIDEOS ?? "auto",
        audios: process.env.RAPIDAPI_YOUTUBE_AUDIOS ?? "auto",
      },
    };
  }

  if (provider === "instagram") {
    return {
      id: "instagram-stories-videos4",
      host: instagramDownloaderHost,
      method: "GET",
      endpoint: "/convert",
      query: {
        url: sourceUrl,
      },
    };
  }

  if (provider === "tiktok") {
    return {
      id: "social-media-video-downloader",
      host: socialMediaDownloaderHost,
      method: "GET",
      endpoint: "/tiktok/v3/post/details",
      query: {
        url: sourceUrl,
      },
    };
  }

  if (provider === "facebook") {
    return {
      id: "social-media-video-downloader",
      host: socialMediaDownloaderHost,
      method: "GET",
      endpoint: "/facebook/v3/post/details",
      query: {
        url: sourceUrl,
      },
    };
  }

  throw new Error(`RapidAPI defaults are not available for ${provider}.`);
}

function tiktokFallbackRequest(sourceUrl: string): RapidApiRequestProfile {
  return {
    id: "tiktok-7scorp-no-watermark",
    host: tiktokFallbackDownloaderHost,
    method: "GET",
    endpoint: "/rich_response/index",
    query: {
      url: sourceUrl,
    },
  };
}

function youtubeSocialMediaRequest(sourceUrl: string): RapidApiRequestProfile {
  return {
    id: "social-media-video-downloader-youtube",
    host: socialMediaDownloaderHost,
    method: "GET",
    endpoint: "/youtube/v3/video/details",
    query: {
      videoId: youtubeVideoId(sourceUrl),
      urlAccess: process.env.RAPIDAPI_YOUTUBE_FALLBACK_URL_ACCESS ?? "proxied",
    },
  };
}

async function requestRapidApiJson(
  request: ReturnType<typeof buildRapidApiRequest>,
) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Number(process.env.RAPIDAPI_VIDEO_DOWNLOADER_TIMEOUT_MS) ||
      defaultTimeoutMs,
  );

  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: {
        "x-rapidapi-key": requireRapidApiKey(),
        "x-rapidapi-host": request.host,
        ...(request.body ? { "content-type": "application/json" } : {}),
      },
      body: request.body,
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = (await response.text()).slice(0, 500).replace(/\s+/g, " ");
      throw new Error(
        `RapidAPI request failed: HTTP ${response.status}. ${body}`,
      );
    }

    return response.json() as Promise<unknown>;
  } finally {
    clearTimeout(timeout);
  }
}

function bestMediaUrl(payload: unknown) {
  const candidates = collectUrlCandidates(payload)
    .filter((candidate) => isProbablyMediaUrl(candidate.url))
    .sort((a, b) => scoreUrlCandidate(b) - scoreUrlCandidate(a));

  return candidates[0]?.url;
}

function collectUrlCandidates(
  value: unknown,
  pathParts: string[] = [],
  output: Array<{ url: string; path: string; label: string }> = [],
) {
  if (!value) {
    return output;
  }

  if (typeof value === "string") {
    if (isHttpUrl(value)) {
      const pathString = pathParts.join(".");
      output.push({
        url: value,
        path: pathString,
        label: pathParts.at(-1) ?? "",
      });
    }

    return output;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectUrlCandidates(item, [...pathParts, String(index)], output),
    );
    return output;
  }

  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectUrlCandidates(child, [...pathParts, key], output);
    }
  }

  return output;
}

function scoreUrlCandidate(candidate: {
  url: string;
  path: string;
  label: string;
}) {
  let score = 0;
  const haystack = `${candidate.path} ${candidate.url}`.toLowerCase();

  if (haystack.includes(".mp4")) score += 40;
  if (haystack.includes("video")) score += 20;
  if (haystack.includes("download")) score += 15;
  if (haystack.includes("render")) score += 10;
  if (haystack.includes("redirector")) score += 10;
  if (haystack.includes("tunnel")) score += 10;
  if (haystack.includes("thumbnail")) score -= 35;
  if (haystack.includes("image")) score -= 25;
  if (haystack.includes(".jpg") || haystack.includes(".webp")) score -= 30;
  if (haystack.includes("audio")) score -= 10;

  return score;
}

function isProbablyMediaUrl(url: string) {
  if (!isHttpUrl(url)) {
    return false;
  }

  const lower = url.toLowerCase();

  if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/.test(lower)) {
    return false;
  }

  return (
    /\.(mp4|mov|webm|m4v|m3u8)(\?|$)/.test(lower) ||
    lower.includes("video") ||
    lower.includes("download") ||
    lower.includes("redirector") ||
    lower.includes("tunnel") ||
    lower.includes("render")
  );
}

function bestString(payload: unknown, keys: string[]) {
  const found = findByKeys(payload, keys);

  return typeof found === "string" && found.trim() ? found.trim() : undefined;
}

function bestNumber(payload: unknown, keys: string[]) {
  const found = findByKeys(payload, keys);
  const parsed = typeof found === "number" ? found : Number(found);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function findByKeys(value: unknown, keys: string[]): unknown {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      const found = findByKeys(child, keys);
      if (found !== undefined) return found;
    }

    return undefined;
  }

  for (const [key, child] of Object.entries(value)) {
    if (keys.includes(key) && child !== undefined && child !== null) {
      return child;
    }

    const found = findByKeys(child, keys);
    if (found !== undefined) return found;
  }

  return undefined;
}

function youtubeVideoId(sourceUrl: string) {
  const url = new URL(sourceUrl);

  if (url.hostname.includes("youtu.be")) {
    return url.pathname.split("/").filter(Boolean)[0] ?? "";
  }

  if (url.pathname.startsWith("/shorts/")) {
    return url.pathname.split("/").filter(Boolean)[1] ?? "";
  }

  return url.searchParams.get("v") ?? "";
}

function filenameForMediaUrl(
  mediaUrl: string,
  provider: MediaProvider,
  contentType?: string,
) {
  try {
    const filename = path.basename(new URL(mediaUrl).pathname);

    if (filename && filename.includes(".")) {
      return filename;
    }
  } catch {
    // Fall through to generated filename.
  }

  return `source-${provider}${extensionForContentType(contentType)}`;
}

function contentTypeForUrl(mediaUrl: string) {
  const lower = mediaUrl.toLowerCase();

  if (lower.includes(".webm")) return "video/webm";
  if (lower.includes(".mov")) return "video/quicktime";
  if (lower.includes(".m3u8")) return "application/vnd.apple.mpegurl";
  if (lower.includes(".mp4") || lower.includes("video")) return "video/mp4";

  return undefined;
}

function extensionForContentType(contentType?: string) {
  if (contentType === "video/webm") return ".webm";
  if (contentType === "video/quicktime") return ".mov";

  return ".mp4";
}

function cleanTitle(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 160);
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function jsonObject(value: Prisma.JsonValue | null | undefined) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function providerEnvName(provider: MediaProvider) {
  return provider === "twitter" ? "X" : provider.toUpperCase();
}

function rapidApiKey() {
  return process.env.RAPIDAPI_VIDEO_DOWNLOADER_KEY ?? process.env.RAPIDAPI_KEY;
}

function requireRapidApiKey() {
  const key = rapidApiKey();

  if (!key) {
    throw new Error(
      "RAPIDAPI_VIDEO_DOWNLOADER_KEY or RAPIDAPI_KEY is required.",
    );
  }

  return key;
}
