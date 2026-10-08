import path from "node:path";
import { z } from "zod";
import type { Prisma } from "@prisma/client";

import type { MediaProvider } from "@/lib/media/source-adapters";

const defaultTimeoutMs = 45_000;
const socialMediaDownloaderHost =
  "social-media-video-downloader.p.rapidapi.com";
const saveNowHost = "p.savenow.to";
const tiktokFallbackDownloaderHost =
  "tiktok-downloader-download-tiktok-videos-without-watermark.p.rapidapi.com";

export type RapidApiResolvedMedia = {
  provider: MediaProvider;
  originalUrl: string;
  mediaUrl: string;
  filename: string;
  title?: string;
  tags?: string[];
  contentType?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  downloader: "rapidapi" | "savenow";
  host: string;
  endpoint: string;
  payload: unknown;
};

export function canResolveWithRapidApi(provider: MediaProvider) {
  return (
    Boolean(rapidApiKey()) &&
    ["instagram", "tiktok", "facebook"].includes(provider)
  );
}

export function canResolveWithProviderApi(provider: MediaProvider) {
  return canResolveWithRapidApi(provider) || canResolveWithSaveNow(provider);
}

export async function resolveRapidApiMedia(input: {
  provider: MediaProvider;
  url: string;
}): Promise<RapidApiResolvedMedia> {
  for await (const resolved of resolveProviderMediaCandidates(input)) {
    return resolved;
  }

  throw new Error("Provider media resolution failed.");
}

export async function* resolveProviderMediaCandidates(input: {
  provider: MediaProvider;
  url: string;
}): AsyncGenerator<RapidApiResolvedMedia> {
  if (input.provider === "youtube") {
    yield await resolveSaveNowYoutubeMedia(input);
    return;
  }

  yield* resolveRapidApiMediaCandidates(input);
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
      const candidate = bestMediaCandidate(payload, {
        provider: input.provider,
      });
      const mediaUrl = candidate?.url;

      if (!mediaUrl) {
        errors.push(`${request.id} did not return a downloadable media URL.`);
        continue;
      }

      const title = suggestedTitleFromPayload(payload, input.provider);
      // URL metadata tags are usually unrelated to the reusable sound.
      // const tags = suggestedTagsFromPayload(payload);
      const tags: string[] = [];
      const contentType = contentTypeForCandidate(candidate);

      hasCandidate = true;

      yield {
        provider: input.provider,
        originalUrl: input.url,
        mediaUrl,
        filename: filenameForMediaUrl(mediaUrl, input.provider, contentType),
        title,
        tags,
        contentType,
        sizeBytes:
          candidate.sizeBytes ??
          bestNumber(payload, ["size", "sizeBytes", "filesize"]),
        durationSeconds:
          candidate.durationSeconds ??
          bestNumber(payload, ["duration", "durationSeconds", "duration_sec"]),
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
  if (input.downloader === "savenow") {
    return {
      downloader: input.downloader,
      savenow: {
        host: input.host,
        endpoint: input.endpoint,
        mediaUrl: input.mediaUrl,
        filename: input.filename,
        contentType: input.contentType,
        title: input.title,
        tags: input.tags,
        sizeBytes: input.sizeBytes,
        durationSeconds: input.durationSeconds,
      },
    } satisfies Prisma.InputJsonObject;
  }

  return {
    downloader: input.downloader,
    rapidApi: {
      host: input.host,
      endpoint: input.endpoint,
      mediaUrl: input.mediaUrl,
      filename: input.filename,
      contentType: input.contentType,
      title: input.title,
      tags: input.tags,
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
  const savenow = jsonObject(root.savenow);
  const mediaUrl = rapidApi.mediaUrl ?? savenow.mediaUrl;

  return typeof mediaUrl === "string" && mediaUrl ? mediaUrl : null;
}

function buildRapidApiRequests(provider: MediaProvider, sourceUrl: string) {
  const primary = buildRapidApiRequest({
    provider,
    sourceUrl,
    profile: defaultRequestForProvider(provider, sourceUrl),
  });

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
  if (provider === "instagram") {
    return {
      id: "social-media-video-downloader",
      host: socialMediaDownloaderHost,
      method: "GET",
      endpoint: "/instagram/v3/media/post/details",
      query: {
        shortcode: instagramShortcode(sourceUrl),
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

async function resolveSaveNowYoutubeMedia(input: {
  provider: MediaProvider;
  url: string;
}): Promise<RapidApiResolvedMedia> {
  if (!canResolveWithSaveNow(input.provider)) {
    throw new Error("VIDEO_DOWNLOAD_API_KEY or SAVENOW_API_KEY is required.");
  }

  const request = buildSaveNowDownloadRequest(input.url);
  const downloadPayload = await requestSaveNowJson(request.url, "download");
  const progressPayload = await pollSaveNowProgress(downloadPayload, request);
  const payload = {
    download: downloadPayload,
    progress: progressPayload,
  };
  const mediaUrl = completedSaveNowMediaUrl(progressPayload);

  if (!mediaUrl) {
    throw new Error("SaveNow did not return a downloadable YouTube MP4 URL.");
  }

  const contentType = "video/mp4";

  return {
    provider: input.provider,
    originalUrl: input.url,
    mediaUrl,
    filename: filenameForMediaUrl(mediaUrl, input.provider, contentType),
    title: suggestedTitleFromPayload(payload, input.provider),
    // URL metadata tags are usually unrelated to the reusable sound.
    // tags: suggestedTagsFromPayload(payload),
    tags: [],
    contentType,
    durationSeconds: bestNumber(payload, [
      "duration",
      "durationSeconds",
      "duration_sec",
    ]),
    downloader: "savenow",
    host: request.host,
    endpoint: request.endpoint,
    payload,
  };
}

function buildSaveNowDownloadRequest(sourceUrl: string) {
  const host = process.env.SAVENOW_HOST ?? saveNowHost;
  const baseUrl = process.env.SAVENOW_BASE_URL ?? `https://${host}`;
  const endpoint =
    process.env.SAVENOW_DOWNLOAD_ENDPOINT ?? "/ajax/download.php";
  const url = new URL(endpoint, baseUrl);

  url.searchParams.set("url", sourceUrl);
  url.searchParams.set("format", process.env.SAVENOW_YOUTUBE_FORMAT ?? "360");
  url.searchParams.set("apikey", requireSaveNowApiKey());
  url.searchParams.set("add_info", "1");
  url.searchParams.set("allow_extended_duration", "0");
  url.searchParams.set("no_merge", "0");

  return {
    host,
    endpoint,
    url,
  };
}

async function pollSaveNowProgress(
  downloadPayload: unknown,
  request: ReturnType<typeof buildSaveNowDownloadRequest>,
) {
  const download = saveNowPayloadSchema.safeParse(downloadPayload);
  if (!download.success)
    throw new Error("SaveNow returned an invalid download response.");
  if (download.data.success === false || download.data.success === 0) {
    throw new Error(saveNowFailureMessage(download.data));
  }
  const progressUrl = saveNowProgressUrl(downloadPayload, request);
  const timeoutMs = Number(process.env.SAVENOW_TIMEOUT_MS) || defaultTimeoutMs;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const payload = await requestSaveNowJson(progressUrl, "progress");
    const progress = saveNowPayloadSchema.safeParse(payload);
    if (!progress.success || progress.data.progress === undefined) {
      throw new Error("SaveNow returned an invalid progress response.");
    }
    // success=0 can still mean pending. Only progress=1000 is terminal.
    if (progress.data.progress >= 1000) {
      if (completedSaveNowMediaUrl(payload)) return payload;
      throw new Error(saveNowFailureMessage(progress.data));
    }
    await sleep(Number(process.env.SAVENOW_POLL_INTERVAL_MS) || 1_000);
  }
  throw new Error(
    `SaveNow YouTube download did not finish within ${Math.round(timeoutMs / 1000)}s.`,
  );
}

const saveNowPayloadSchema = z
  .object({
    success: z.union([z.boolean(), z.number()]).optional(),
    progress: z.number().finite().optional(),
    download_url: z.string().nullish(),
    text: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();

function completedSaveNowMediaUrl(payload: unknown) {
  const parsed = saveNowPayloadSchema.safeParse(payload);
  if (!parsed.success) return undefined;
  const result = parsed.data;
  if (
    result.progress === undefined ||
    result.progress < 1000 ||
    (result.success !== true && result.success !== 1)
  )
    return undefined;
  const url = result.download_url?.trim();
  return url && isHttpUrl(url) ? url : undefined;
}

function saveNowFailureMessage(payload: z.infer<typeof saveNowPayloadSchema>) {
  let detail =
    payload.text?.trim() ||
    payload.message?.trim() ||
    "The job finished without a usable media file.";
  for (const key of [
    process.env.VIDEO_DOWNLOAD_API_KEY,
    process.env.SAVENOW_API_KEY,
  ]) {
    if (key) detail = detail.replaceAll(key, "[redacted]");
  }
  detail = detail
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/<[^>]*>/g, "")
    .slice(0, 240);
  return `SaveNow download failed: ${detail}`;
}

function saveNowProgressUrl(
  payload: unknown,
  request: ReturnType<typeof buildSaveNowDownloadRequest>,
) {
  const explicit = bestString(payload, [
    "progress_url",
    "progressUrl",
    "progress",
  ]);

  if (explicit) {
    return new URL(explicit, request.url.origin);
  }

  const id = bestString(payload, ["id", "jobId", "job_id"]);

  if (!id) {
    throw new Error("SaveNow did not return a progress id.");
  }

  const endpoint =
    process.env.SAVENOW_PROGRESS_ENDPOINT ?? "/ajax/progress.php";
  const url = new URL(endpoint, request.url.origin);

  url.searchParams.set("id", id);

  return url;
}

async function requestSaveNowJson(url: URL, label: string) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Number(process.env.SAVENOW_REQUEST_TIMEOUT_MS) || defaultTimeoutMs,
  );

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "manual",
    });

    if (!response.ok) {
      throw new Error(
        `SaveNow ${label} request failed: HTTP ${response.status}.`,
      );
    }

    try {
      const payload: unknown = await response.json();
      return payload;
    } catch {
      throw new Error(`SaveNow ${label} returned invalid JSON.`);
    }
  } finally {
    clearTimeout(timeout);
  }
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

async function requestRapidApiJson(
  request: ReturnType<typeof buildRapidApiRequest>,
) {
  const maxAttempts = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await requestRapidApiJsonOnce(request);
    } catch (error) {
      lastError =
        error instanceof Error ? error : new Error("RapidAPI failed.");

      if (!isRetryableRapidApiError(lastError) || attempt === maxAttempts) {
        throw lastError;
      }

      await sleep(400 * attempt);
    }
  }

  throw lastError ?? new Error("RapidAPI failed.");
}

async function requestRapidApiJsonOnce(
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

function isRetryableRapidApiError(error: Error) {
  return /HTTP (403|408|409|425|429|5\d\d)/.test(error.message);
}

function bestMediaCandidate(
  payload: unknown,
  options: { provider: MediaProvider },
) {
  const candidates = collectUrlCandidates(payload)
    .filter((candidate) => !isSubtitleCandidate(candidate))
    .filter((candidate) => isProbablyMediaUrl(candidate.url));

  if (options.provider === "youtube") {
    return candidates
      .filter((candidate) => candidateHasAudio(candidate))
      .filter((candidate) => candidateHasVideo(candidate))
      .sort((a, b) => scoreYouTubeCandidate(b) - scoreYouTubeCandidate(a))[0];
  }

  const videoCandidates = candidates.filter(
    (candidate) => !isAudioOnlyCandidate(candidate),
  );
  const preferredCandidates =
    videoCandidates.length > 0 ? videoCandidates : candidates;

  return preferredCandidates.sort(
    (a, b) => scoreUrlCandidate(b) - scoreUrlCandidate(a),
  )[0];
}

function collectUrlCandidates(
  value: unknown,
  pathParts: string[] = [],
  output: UrlCandidate[] = [],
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
      if (typeof child === "string" && isHttpUrl(child)) {
        output.push({
          url: child,
          path: [...pathParts, key].join("."),
          label: String(
            valueOfKey(value, ["label", "quality", "qualityLabel"]) ?? key,
          ),
          mimeType: stringValue(
            valueOfKey(value, ["mimeType", "mime_type", "contentType"]),
          ),
          hasAudio: booleanValue(valueOfKey(value, ["hasAudio"])),
          hasVideo: booleanValue(valueOfKey(value, ["hasVideo"])),
          width: numberValue(valueOfKey(value, ["width"])),
          height: numberValue(valueOfKey(value, ["height"])),
          sizeBytes: bestNumber(value, [
            "contentLength",
            "size",
            "sizeBytes",
            "filesize",
          ]),
          durationSeconds: durationSecondsFromCandidate(value),
        });
        continue;
      }

      collectUrlCandidates(child, [...pathParts, key], output);
    }
  }

  return output;
}

type UrlCandidate = {
  url: string;
  path: string;
  label: string;
  mimeType?: string;
  hasAudio?: boolean;
  hasVideo?: boolean;
  width?: number;
  height?: number;
  sizeBytes?: number;
  durationSeconds?: number;
};

function scoreUrlCandidate(candidate: UrlCandidate) {
  let score = 0;
  const haystack =
    `${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();

  if (haystack.includes(".mp4")) score += 40;
  if (haystack.includes("video")) score += 20;
  if (haystack.includes("videos.")) score += 80;
  if (candidate.hasAudio) score += 80;
  if (candidate.hasAudio === false) score -= 80;
  if (haystack.includes("download")) score += 15;
  if (haystack.includes("render")) score += 10;
  if (haystack.includes("redirector")) score += 10;
  if (haystack.includes("tunnel")) score += 10;
  if (haystack.includes("audios.") || haystack.includes("audio/")) {
    score -= 200;
  }
  if (haystack.includes("thumbnail")) score -= 35;
  if (haystack.includes("image")) score -= 25;
  if (haystack.includes(".jpg") || haystack.includes(".webp")) score -= 30;
  if (haystack.includes("audio")) score -= 10;

  return score;
}

function candidateHasAudio(candidate: UrlCandidate) {
  const haystack =
    `${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();

  return candidate.hasAudio === true || haystack.includes("mp4a");
}

function candidateHasVideo(candidate: UrlCandidate) {
  const haystack =
    `${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();

  return (
    candidate.hasVideo === true ||
    haystack.includes("video/") ||
    candidate.path.includes("videos.")
  );
}

function scoreYouTubeCandidate(candidate: UrlCandidate) {
  let score = scoreUrlCandidate(candidate);
  const haystack =
    `${candidate.label} ${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();
  const height = candidate.height ?? qualityHeight(candidate.label);

  if (haystack.includes("video/mp4")) score += 200;
  if (haystack.includes("video/webm")) score -= 100;
  if (candidate.hasAudio === true) score += 150;
  if (candidate.hasVideo === true) score += 150;

  if (height) {
    score += 200 - Math.abs(height - 360);
    if (height > 720) score -= height - 720;
  }

  return score;
}

function isProbablyMediaUrl(url: string) {
  if (!isHttpUrl(url)) {
    return false;
  }

  const lower = url.toLowerCase();

  if (lower.includes("format=webvtt") || lower.includes(".vtt")) {
    return false;
  }

  if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/.test(lower)) {
    return false;
  }

  return (
    /\.(mp4|mov|webm|m4v|m3u8)(\?|$)/.test(lower) ||
    lower.includes("video") ||
    lower.includes("download") ||
    lower.includes("redirector") ||
    lower.includes("tunnel") ||
    lower.includes("rproxy") ||
    lower.includes("render")
  );
}

function isSubtitleCandidate(candidate: UrlCandidate) {
  const haystack =
    `${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();

  return (
    haystack.includes("caption") ||
    haystack.includes("subtitle") ||
    haystack.includes("webvtt") ||
    haystack.includes("text/vtt") ||
    haystack.includes("format=webvtt")
  );
}

function isAudioOnlyCandidate(candidate: UrlCandidate) {
  const haystack =
    `${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();

  return (
    haystack.includes("audios.") ||
    haystack.includes("audio/") ||
    haystack.includes("music/")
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

function findAllByKeys(value: unknown, keys: string[], output: unknown[] = []) {
  if (!value || typeof value !== "object") {
    return output;
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      findAllByKeys(child, keys, output);
    }

    return output;
  }

  for (const [key, child] of Object.entries(value)) {
    if (keys.includes(key) && child !== undefined && child !== null) {
      output.push(child);
    }

    findAllByKeys(child, keys, output);
  }

  return output;
}

function valueOfKey(value: object, keys: string[]) {
  for (const key of keys) {
    if (key in value) {
      return (value as Record<string, unknown>)[key];
    }
  }

  return undefined;
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberValue(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function booleanValue(value: unknown) {
  return typeof value === "boolean" ? value : undefined;
}

function durationSecondsFromCandidate(value: object) {
  const approxDurationMs = numberValue(valueOfKey(value, ["approxDurationMs"]));

  if (approxDurationMs !== undefined) {
    return approxDurationMs / 1000;
  }

  return numberValue(
    valueOfKey(value, ["duration", "durationSeconds", "duration_sec"]),
  );
}

function qualityHeight(value: string) {
  const match = value.match(/(\d{3,4})p/i);

  return match ? Number(match[1]) : undefined;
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

function contentTypeForCandidate(candidate: UrlCandidate) {
  const haystack =
    `${candidate.path} ${candidate.url} ${candidate.mimeType ?? ""}`.toLowerCase();

  if (candidate.mimeType && !haystack.includes("audios.")) {
    return candidate.mimeType;
  }

  if (candidate.path.includes("videos.")) {
    return "video/mp4";
  }

  return contentTypeForUrl(candidate.url);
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

function suggestedTitleFromPayload(payload: unknown, provider: MediaProvider) {
  const titleLimit = provider === "instagram" ? 20 : 160;
  const caption = bestString(payload, [
    "caption",
    "description",
    "desc",
    "text",
  ]);

  if (provider === "instagram" && caption) {
    return cleanTitle(
      stripCaptionNoise(caption.split(/\r?\n/)[0] ?? ""),
      titleLimit,
    );
  }

  const explicitTitle = bestStringSkippingKeys(
    payload,
    ["title", "name"],
    ["hashtags", "hashtag", "tags", "tag"],
  );

  if (explicitTitle) {
    return cleanTitle(stripCaptionNoise(explicitTitle), titleLimit);
  }

  return caption
    ? cleanTitle(stripCaptionNoise(caption.split(/\r?\n/)[0] ?? ""), titleLimit)
    : undefined;
}

/*
function suggestedTagsFromPayload(payload: unknown) {
  const explicitTagValues = findAllByKeys(payload, [
    "hashtags",
    "hashtag",
    "tags",
    "tag",
  ]);
  const textValues = findAllByKeys(payload, [
    "title",
    "caption",
    "description",
    "desc",
    "text",
  ]);
  const allStringValues = findAllStrings(payload);
  const tags: string[] = [];

  for (const value of explicitTagValues) {
    collectTagStrings(value, tags);
  }

  for (const value of textValues) {
    if (typeof value !== "string") {
      continue;
    }

    for (const match of value.matchAll(/#([\p{L}\p{N}_-]{1,64})/gu)) {
      appendSuggestedTag(tags, match[1]);
    }
  }

  for (const value of allStringValues) {
    collectHashtagsFromString(value, tags);
    collectInstagramTagUrlsFromString(value, tags);
  }

  return tags;
}

function collectHashtagsFromString(value: string, tags: string[]) {
  for (const match of value.matchAll(/#([\p{L}\p{N}_-]{1,64})/gu)) {
    appendSuggestedTag(tags, match[1]);
  }
}

function collectInstagramTagUrlsFromString(value: string, tags: string[]) {
  for (const match of value.matchAll(
    /instagram\.com\/explore\/tags\/([^/?#\s]+)/giu,
  )) {
    appendSuggestedTag(tags, match[1]);
  }
}

function collectTagStrings(value: unknown, tags: string[]) {
  if (typeof value === "string") {
    appendSuggestedTag(tags, value);
    return;
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      collectTagStrings(child, tags);
    }

    return;
  }

  if (!value || typeof value !== "object") {
    return;
  }

  for (const key of ["name", "title", "text", "tag", "hashtag"]) {
    const tag = valueOfKey(value, [key]);

    if (typeof tag === "string") {
      appendSuggestedTag(tags, tag);
      return;
    }
  }
}

function appendSuggestedTag(tags: string[], value: string) {
  const tag = normalizeSuggestedTag(value);

  if (!tag || tags.includes(tag) || tags.length >= 12) {
    return;
  }

  tags.push(tag);
}

function normalizeSuggestedTag(value: string) {
  return value
    .trim()
    .replace(/^#+/, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}
*/

function stripCaptionNoise(value: string) {
  return value
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/#[\p{L}\p{N}_-]+/gu, "")
    .replace(/@\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTitle(value: string, maxLength = 160) {
  const cleaned = value
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim()
    .replace(/[.,;:!?-]+$/g, "")
    .trim();

  return cleaned || undefined;
}

function bestStringSkippingKeys(
  payload: unknown,
  keys: string[],
  skippedKeys: string[],
) {
  const found = findByKeysSkippingKeys(payload, keys, skippedKeys);

  return typeof found === "string" && found.trim() ? found.trim() : undefined;
}

function findByKeysSkippingKeys(
  value: unknown,
  keys: string[],
  skippedKeys: string[],
): unknown {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      const found = findByKeysSkippingKeys(child, keys, skippedKeys);
      if (found !== undefined) return found;
    }

    return undefined;
  }

  for (const [key, child] of Object.entries(value)) {
    if (skippedKeys.includes(key)) {
      continue;
    }

    if (keys.includes(key) && child !== undefined && child !== null) {
      return child;
    }

    const found = findByKeysSkippingKeys(child, keys, skippedKeys);
    if (found !== undefined) return found;
  }

  return undefined;
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function findAllStrings(value: unknown, output: string[] = []) {
  if (typeof value === "string") {
    if (value.trim()) {
      output.push(value.trim());
    }

    return output;
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      findAllStrings(child, output);
    }

    return output;
  }

  if (!value || typeof value !== "object") {
    return output;
  }

  for (const child of Object.values(value)) {
    findAllStrings(child, output);
  }

  return output;
}

function instagramShortcode(sourceUrl: string) {
  try {
    const parts = new URL(sourceUrl).pathname.split("/").filter(Boolean);
    const mediaTypeIndex = parts.findIndex((part) =>
      ["p", "reel", "reels", "tv"].includes(part),
    );

    if (mediaTypeIndex >= 0 && parts[mediaTypeIndex + 1]) {
      return parts[mediaTypeIndex + 1];
    }

    return parts.at(-1) ?? sourceUrl;
  } catch {
    return sourceUrl;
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

function canResolveWithSaveNow(provider: MediaProvider) {
  return provider === "youtube" && Boolean(saveNowApiKey());
}

function saveNowApiKey() {
  return process.env.VIDEO_DOWNLOAD_API_KEY ?? process.env.SAVENOW_API_KEY;
}

function requireSaveNowApiKey() {
  const key = saveNowApiKey();

  if (!key) {
    throw new Error("VIDEO_DOWNLOAD_API_KEY or SAVENOW_API_KEY is required.");
  }

  return key;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
