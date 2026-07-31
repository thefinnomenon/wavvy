import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { canonicalSourceUrl } from "@/lib/media/canonical-source-url";
import {
  detectMediaProvider,
  type MediaProvider,
} from "@/lib/media/source-adapters";
import { isR2Configured } from "@/lib/env/server";
import { mediaStorage } from "@/lib/storage/media-storage";
import {
  localPreviewSourceDirectory,
  tempPreviewSourceKey,
} from "@/lib/storage/r2-keys";
import { downloadSourceMedia } from "@/server/importers/media-downloader";
import {
  canResolveWithProviderApi,
  rapidApiMetadata,
  resolveProviderMediaCandidates,
} from "@/server/importers/rapidapi-media";
import { getUploadActorForRequest } from "@/server/services/upload-access";
import { storeLocalDownloadedMedia } from "@/server/uploads/local-upload-storage";

const createPreviewSchema = z.object({
  url: z.string().url(),
});

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const user = await getUploadActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Sign in to preview a source." },
      { status: 401 },
    );
  }

  const parsed = createPreviewSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { message: "Paste a valid source URL." },
      { status: 400 },
    );
  }

  const originalUrl = parsed.data.url;
  const sourceUrl = canonicalSourceUrl(originalUrl);
  const provider = detectMediaProvider(sourceUrl);

  if (!canPreviewProvider(provider)) {
    return NextResponse.json(
      { message: `No preview downloader is available for ${provider} URLs.` },
      { status: 400 },
    );
  }

  const previewId = randomUUID();

  try {
    const acquired = await acquirePreviewSource({
      previewId,
      userId: user.id,
      sourceUrl,
      provider,
    });

    return NextResponse.json({
      objectKey: acquired.objectKey,
      provider,
      filename: acquired.filename,
      title: acquired.title,
      tags: acquired.tags,
      sizeBytes: acquired.sizeBytes,
      durationSeconds: acquired.durationSeconds,
      contentType: acquired.contentType,
      sourceUrl,
      mediaUrl: `/api/source-previews/media?key=${encodeURIComponent(
        acquired.objectKey,
      )}&filename=${encodeURIComponent(acquired.filename)}`,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Preview media could not be acquired.";

    return NextResponse.json({ message }, { status: 502 });
  }
}

async function acquirePreviewSource(input: {
  previewId: string;
  userId: string;
  sourceUrl: string;
  provider: MediaProvider;
}) {
  if (input.provider === "direct-audio" || input.provider === "direct-video") {
    const downloaded = await downloadSourceMedia({
      submissionId: `preview-${input.previewId}`,
      url: input.sourceUrl,
    });

    return storePreviewBody({
      previewId: input.previewId,
      userId: input.userId,
      filename: downloaded.filename,
      contentType:
        downloaded.contentType ?? contentTypeFor(downloaded.filename),
      body: await readFile(downloaded.absolutePath),
      title: downloaded.title,
      sizeBytes: downloaded.sizeBytes,
      metadata: {
        downloader: downloaded.downloader,
      },
    });
  }

  const errors: string[] = [];

  for await (const resolved of resolveProviderMediaCandidates({
    provider: input.provider,
    url: input.sourceUrl,
  })) {
    const response = await fetchResolvedMedia(resolved.mediaUrl);

    if (!response.ok) {
      errors.push(
        `${resolved.host}${resolved.endpoint} media URL download failed: HTTP ${response.status}.`,
      );
      continue;
    }

    const body = Buffer.from(await response.arrayBuffer());
    const contentType =
      response.headers.get("content-type") ??
      resolved.contentType ??
      contentTypeFor(resolved.filename);

    if (!isPreviewMediaBody(body, contentType)) {
      errors.push(
        `${resolved.host}${resolved.endpoint} media URL returned a non-media body.`,
      );
      continue;
    }

    return storePreviewBody({
      previewId: input.previewId,
      userId: input.userId,
      filename: resolved.filename,
      contentType,
      body,
      title: resolved.title,
      tags: resolved.tags,
      sizeBytes:
        resolved.sizeBytes ??
        (Number(response.headers.get("content-length")) || undefined),
      durationSeconds: resolved.durationSeconds,
      metadata: rapidApiMetadata(resolved),
    });
  }

  throw new Error(errors.join(" ") || "RapidAPI media URL download failed.");
}

async function fetchResolvedMedia(mediaUrl: string) {
  return fetch(mediaUrl);
}

async function storePreviewBody(input: {
  previewId: string;
  userId: string;
  filename: string;
  contentType: string;
  body: Buffer | Uint8Array;
  title?: string;
  tags?: string[];
  sizeBytes?: number;
  durationSeconds?: number;
  metadata: Record<string, unknown>;
}) {
  if (isR2Configured()) {
    const objectKey = tempPreviewSourceKey({
      userId: input.userId,
      previewId: input.previewId,
      filename: input.filename,
    });

    await mediaStorage.putObject({
      key: objectKey,
      body: input.body,
      contentType: input.contentType,
    });

    return {
      objectKey,
      filename: input.filename,
      contentType: input.contentType,
      title: input.title,
      tags: input.tags,
      sizeBytes: input.sizeBytes ?? input.body.byteLength,
      durationSeconds: input.durationSeconds,
      metadata: input.metadata,
    };
  }

  const stored = await storeLocalDownloadedMedia({
    submissionId: localPreviewSourceDirectory({
      userId: input.userId,
      previewId: input.previewId,
    }),
    filename: input.filename,
    body: input.body,
  });

  return {
    objectKey: stored.objectKey,
    filename: input.filename,
    contentType: input.contentType,
    title: input.title,
    tags: input.tags,
    sizeBytes: input.sizeBytes ?? input.body.byteLength,
    durationSeconds: input.durationSeconds,
    metadata: {
      ...input.metadata,
      storage: "local",
      localPath: stored.absolutePath,
    },
  };
}

function canPreviewProvider(provider: MediaProvider) {
  return (
    provider === "direct-audio" ||
    provider === "direct-video" ||
    canResolveWithProviderApi(provider)
  );
}

function contentTypeFor(filename: string) {
  const lower = filename.toLowerCase();

  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a") || lower.endsWith(".aac")) return "audio/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (lower.endsWith(".mp4")) return "video/mp4";

  return "application/octet-stream";
}

function isPreviewMediaBody(body: Buffer | Uint8Array, contentType: string) {
  if (body.byteLength < 12) {
    return false;
  }

  const firstBytes = Buffer.from(body.subarray(0, 32));
  const firstText = firstBytes.toString("utf8").trimStart().toLowerCase();

  if (
    firstText.startsWith("webvtt") ||
    firstText.startsWith("<!doctype") ||
    firstText.startsWith("<html") ||
    firstText.startsWith("{")
  ) {
    return false;
  }

  if (contentType.startsWith("video/")) {
    return (
      firstBytes.subarray(4, 8).toString("ascii") === "ftyp" ||
      firstBytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    );
  }

  if (contentType.startsWith("audio/")) {
    return (
      firstBytes.subarray(4, 8).toString("ascii") === "ftyp" ||
      firstBytes.subarray(0, 3).toString("ascii") === "ID3" ||
      (firstBytes[0] === 0xff && (firstBytes[1] & 0xe0) === 0xe0)
    );
  }

  return true;
}
