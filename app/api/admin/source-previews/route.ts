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
import { tempPreviewSourceKey } from "@/lib/storage/r2-keys";
import { downloadSourceMedia } from "@/server/importers/media-downloader";
import {
  canResolveWithRapidApi,
  rapidApiMetadata,
  resolveRapidApiMediaCandidates,
} from "@/server/importers/rapidapi-media";
import { getAdminActorForRequest } from "@/server/services/admin-access";
import { storeLocalDownloadedMedia } from "@/server/uploads/local-upload-storage";

const createPreviewSchema = z.object({
  url: z.string().url(),
});

export async function POST(request: Request) {
  const user = await getAdminActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Admin password is required." },
      { status: 403 },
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
      sourceUrl,
      provider,
    });

    return NextResponse.json({
      objectKey: acquired.objectKey,
      provider,
      filename: acquired.filename,
      title: acquired.title,
      sizeBytes: acquired.sizeBytes,
      durationSeconds: acquired.durationSeconds,
      contentType: acquired.contentType,
      sourceUrl,
      mediaUrl: `/api/admin/source-previews/media?key=${encodeURIComponent(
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

  for await (const resolved of resolveRapidApiMediaCandidates({
    provider: input.provider,
    url: input.sourceUrl,
  })) {
    const response = await fetchResolvedMedia(resolved.mediaUrl, {
      provider: input.provider,
      sourceUrl: input.sourceUrl,
    });

    if (!response.ok) {
      errors.push(
        `${resolved.host}${resolved.endpoint} media URL download failed: HTTP ${response.status}.`,
      );
      continue;
    }

    return storePreviewBody({
      previewId: input.previewId,
      filename: resolved.filename,
      contentType:
        response.headers.get("content-type") ??
        resolved.contentType ??
        contentTypeFor(resolved.filename),
      body: Buffer.from(await response.arrayBuffer()),
      title: resolved.title,
      sizeBytes:
        resolved.sizeBytes ??
        (Number(response.headers.get("content-length")) || undefined),
      durationSeconds: resolved.durationSeconds,
      metadata: rapidApiMetadata(resolved),
    });
  }

  throw new Error(errors.join(" ") || "RapidAPI media URL download failed.");
}

async function fetchResolvedMedia(
  mediaUrl: string,
  input: { provider: MediaProvider; sourceUrl: string },
) {
  if (input.provider !== "youtube") {
    return fetch(mediaUrl);
  }

  return fetch(mediaUrl, {
    headers: {
      accept: "video/mp4,video/webm,video/*;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      range: "bytes=0-",
      referer: youtubeRefererFor(input.sourceUrl),
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    },
    redirect: "follow",
  });
}

async function storePreviewBody(input: {
  previewId: string;
  filename: string;
  contentType: string;
  body: Buffer | Uint8Array;
  title?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  metadata: Record<string, unknown>;
}) {
  if (isR2Configured()) {
    const objectKey = tempPreviewSourceKey(input.previewId, input.filename);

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
      sizeBytes: input.sizeBytes ?? input.body.byteLength,
      durationSeconds: input.durationSeconds,
      metadata: input.metadata,
    };
  }

  const stored = await storeLocalDownloadedMedia({
    submissionId: `preview-${input.previewId}`,
    filename: input.filename,
    body: input.body,
  });

  return {
    objectKey: stored.objectKey,
    filename: input.filename,
    contentType: input.contentType,
    title: input.title,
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
    canResolveWithRapidApi(provider)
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

function youtubeRefererFor(sourceUrl: string) {
  try {
    const url = new URL(sourceUrl);
    const videoId = url.pathname.startsWith("/shorts/")
      ? url.pathname.split("/").filter(Boolean)[1]
      : url.searchParams.get("v");

    return videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : "https://www.youtube.com/";
  } catch {
    return "https://www.youtube.com/";
  }
}
