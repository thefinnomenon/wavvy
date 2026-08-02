import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { localDataDir } from "@/lib/local-data-dir";
import { isR2Configured } from "@/lib/env/server";
import { isPreviewObjectKeyForUser } from "@/lib/storage/r2-keys";
import { mediaStorage } from "@/lib/storage/media-storage";
import { getUploadActorForRequest } from "@/server/services/upload-access";

export async function GET(request: Request) {
  const user = await getUploadActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Sign in to view preview media." },
      { status: 401 },
    );
  }

  const url = new URL(request.url);
  const objectKey = url.searchParams.get("key");
  const filename =
    url.searchParams.get("filename") ??
    path.basename(objectKey ?? "source.mp4");

  if (
    !objectKey ||
    !isPreviewObjectKeyForUser(objectKey, user.id) ||
    filename !== path.basename(filename)
  ) {
    return NextResponse.json(
      { message: "Invalid preview media path." },
      { status: 400 },
    );
  }

  const range = request.headers.get("range");

  try {
    if (objectKey.startsWith("local/")) {
      return localMediaResponse({
        objectKey,
        contentType: null,
        filename,
        range,
      });
    }

    if (!isR2Configured()) {
      return NextResponse.json(
        { message: "Preview media is not available in local storage." },
        { status: 404 },
      );
    }

    const object = await mediaStorage.getObject({
      key: objectKey,
      range,
    });

    return new Response(object.body, {
      status: object.contentRange ? 206 : 200,
      headers: mediaHeaders(object, filename),
    });
  } catch (error) {
    return NextResponse.json(
      {
        message: `Preview media could not be loaded: ${
          error instanceof Error ? error.message : "storage read failed"
        }.`,
      },
      { status: 502 },
    );
  }
}

function mediaHeaders(
  object: Awaited<ReturnType<typeof mediaStorage.getObject>>,
  filename: string,
) {
  const headers = new Headers();

  if (object.contentLength !== undefined) {
    headers.set("content-length", String(object.contentLength));
  }

  if (object.contentRange) {
    headers.set("content-range", object.contentRange);
  }

  if (object.acceptRanges) {
    headers.set("accept-ranges", object.acceptRanges);
  }

  if (object.eTag) {
    headers.set("etag", object.eTag);
  }

  if (object.lastModified) {
    headers.set("last-modified", object.lastModified.toUTCString());
  }

  headers.set("content-type", object.contentType ?? contentTypeFor(filename));
  headers.set("cache-control", "private, max-age=300");

  return headers;
}

async function localMediaResponse(input: {
  objectKey: string;
  contentType: string | null;
  filename: string;
  range: string | null;
}) {
  const localPath = localDataDir(input.objectKey.slice("local/".length));
  const stats = await stat(localPath);
  const range = parseRange(input.range, stats.size);
  const body = await readFile(localPath);

  if (range) {
    return new Response(body.subarray(range.start, range.end + 1), {
      status: 206,
      headers: {
        "content-length": String(range.end - range.start + 1),
        "content-range": `bytes ${range.start}-${range.end}/${stats.size}`,
        "content-type": input.contentType ?? contentTypeFor(input.filename),
        "cache-control": "private, max-age=300",
        "accept-ranges": "bytes",
      },
    });
  }

  return new Response(body, {
    headers: {
      "content-length": String(stats.size),
      "content-type": input.contentType ?? contentTypeFor(input.filename),
      "cache-control": "private, max-age=300",
      "accept-ranges": "bytes",
    },
  });
}

function parseRange(rangeHeader: string | null, size: number) {
  const match = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);

  if (!match) {
    return null;
  }

  const [, rawStart, rawEnd] = match;
  const start = rawStart ? Number(rawStart) : 0;
  const end = rawEnd ? Number(rawEnd) : size - 1;

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= size
  ) {
    return null;
  }

  return {
    start,
    end: Math.min(end, size - 1),
  };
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
