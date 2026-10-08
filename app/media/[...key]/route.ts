import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { isR2Configured } from "@/lib/env/server";
import { mediaStorage } from "@/lib/storage/media-storage";
import { recordMediaRequest } from "@/server/services/media-analytics";

type MediaRouteContext = {
  params: Promise<{
    key: string[];
  }>;
};

export async function GET(request: Request, context: MediaRouteContext) {
  const response = await serveMedia(request, context, false);
  recordMediaRequest(request, response);
  return response;
}

export async function HEAD(request: Request, context: MediaRouteContext) {
  return serveMedia(request, context, true);
}

async function serveMedia(
  request: Request,
  context: MediaRouteContext,
  headOnly: boolean,
) {
  const { key: keyParts } = await context.params;
  const key = keyParts.join("/");

  if (!isSafeMediaKey(keyParts)) {
    return NextResponse.json(
      { message: "Invalid media key." },
      { status: 400 },
    );
  }

  const localPath = localPathForMediaKey(key);

  if (localPath) {
    try {
      const metadata = await stat(localPath);
      const range = parseRange(request.headers.get("range"), metadata.size);
      const body = await readFile(localPath);
      const contentType = contentTypeForPath(localPath);

      if (range) {
        return new Response(
          headOnly ? null : body.subarray(range.start, range.end + 1),
          {
            status: 206,
            headers: {
              "accept-ranges": "bytes",
              "cache-control": "public, max-age=0",
              "content-length": String(range.end - range.start + 1),
              "content-range": `bytes ${range.start}-${range.end}/${metadata.size}`,
              "content-type": contentType,
            },
          },
        );
      }

      return new Response(headOnly ? null : body, {
        headers: {
          "accept-ranges": "bytes",
          "cache-control": "public, max-age=0",
          "content-length": String(metadata.size),
          "content-type": contentType,
        },
      });
    } catch {
      if (key.startsWith("local/") || !isR2Configured()) {
        return NextResponse.json(
          { message: "Media not found." },
          { status: 404 },
        );
      }
    }
  }

  if (isR2Configured()) {
    try {
      const object = await mediaStorage.getObject({
        key,
        range: request.headers.get("range"),
      });

      const headers = new Headers({
        "accept-ranges": object.acceptRanges ?? "bytes",
        "cache-control": "public, max-age=0",
        "content-type": object.contentType ?? contentTypeForPath(key),
      });

      if (object.contentLength !== undefined) {
        headers.set("content-length", String(object.contentLength));
      }

      if (object.contentRange) {
        headers.set("content-range", object.contentRange);
      }

      if (object.eTag) {
        headers.set("etag", object.eTag);
      }

      if (object.lastModified) {
        headers.set("last-modified", object.lastModified.toUTCString());
      }

      return new Response(headOnly ? null : object.body, {
        status: object.contentRange ? 206 : 200,
        headers,
      });
    } catch {
      return NextResponse.json(
        { message: "Media not found." },
        { status: 404 },
      );
    }
  }

  return NextResponse.json({ message: "Media not found." }, { status: 404 });
}

function parseRange(header: string | null, size: number) {
  if (!header) {
    return null;
  }

  const match = header.match(/^bytes=(\d*)-(\d*)$/);

  if (!match) {
    return null;
  }

  const [, rawStart, rawEnd] = match;
  const start = rawStart ? Number(rawStart) : 0;
  const end = rawEnd ? Number(rawEnd) : size - 1;

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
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

function isSafeMediaKey(parts: string[]) {
  return parts.length > 0 && parts.every((part) => part && part !== "..");
}

function localPathForMediaKey(key: string) {
  if (key.startsWith("local/")) {
    return resolveInside(
      path.join(process.cwd(), ".local"),
      key.slice("local/".length),
    );
  }

  return resolveInside(path.join(process.cwd(), "public", "media"), key);
}

function resolveInside(root: string, key: string) {
  const resolved = path.resolve(root, key);

  return resolved.startsWith(path.resolve(root) + path.sep) ? resolved : null;
}

function contentTypeForPath(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".mp3":
      return "audio/mpeg";
    case ".mp4":
      return "video/mp4";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}
