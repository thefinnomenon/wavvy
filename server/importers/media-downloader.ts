import { stat } from "node:fs/promises";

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
  downloader: "fetch";
};

export function canDownloadProvider(provider: MediaProvider) {
  return provider === "direct-audio" || provider === "direct-video";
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

  throw new Error(
    `${provider} URLs must be acquired through a configured provider API preview before submission.`,
  );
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
  const stats = await stat(stored.absolutePath);

  return {
    provider: input.provider,
    originalUrl: input.url,
    objectKey: stored.objectKey,
    absolutePath: stored.absolutePath,
    filename,
    title: titleFromFilename(filename),
    contentType,
    sizeBytes: stats.size,
    downloader: "fetch",
  };
}

function filenameFromUrl(url: string, contentType?: string) {
  const parsed = new URL(url);
  const pathnameName = parsed.pathname.split("/").filter(Boolean).at(-1);

  if (pathnameName && pathnameName.includes(".")) {
    return pathnameName;
  }

  return `source${extensionForContentType(contentType)}`;
}

function titleFromFilename(filename: string) {
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

function extensionForContentType(contentType?: string) {
  if (!contentType) {
    return ".bin";
  }

  if (contentType.includes("mpeg")) {
    return ".mp3";
  }

  if (contentType.includes("mp4")) {
    return ".mp4";
  }

  if (contentType.includes("quicktime")) {
    return ".mov";
  }

  if (contentType.includes("webm")) {
    return ".webm";
  }

  return ".bin";
}
