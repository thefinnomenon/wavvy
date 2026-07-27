import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { NextResponse } from "next/server";

import { localDataDir } from "@/lib/local-data-dir";
import { getAdminActorForRequest } from "@/server/services/admin-access";

type RouteContext = {
  params: Promise<{
    previewId: string;
    filename: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const user = await getAdminActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Admin password is required." },
      { status: 403 },
    );
  }

  const { previewId, filename } = await context.params;

  if (
    !/^[a-f0-9-]{36}$/i.test(previewId) ||
    filename !== path.basename(filename)
  ) {
    return NextResponse.json(
      { message: "Invalid preview path." },
      { status: 400 },
    );
  }

  const absolutePath = localDataDir("imports", `preview-${previewId}`, filename);
  const stats = await stat(absolutePath);
  const range = request.headers.get("range");
  const contentType = contentTypeFor(filename);

  if (range) {
    const parsed = parseRange(range, stats.size);

    if (!parsed) {
      return new Response(null, {
        status: 416,
        headers: {
          "content-range": `bytes */${stats.size}`,
          "accept-ranges": "bytes",
        },
      });
    }

    const stream = Readable.toWeb(
      createReadStream(absolutePath, {
        start: parsed.start,
        end: parsed.end,
      }),
    );

    return new Response(stream as BodyInit, {
      status: 206,
      headers: {
        "content-type": contentType,
        "content-length": String(parsed.end - parsed.start + 1),
        "content-range": `bytes ${parsed.start}-${parsed.end}/${stats.size}`,
        "accept-ranges": "bytes",
        "cache-control": "private, max-age=3600",
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(absolutePath));

  return new Response(stream as BodyInit, {
    headers: {
      "content-type": contentType,
      "content-length": String(stats.size),
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=3600",
    },
  });
}

function parseRange(range: string, size: number) {
  const match = range.match(/^bytes=(\d*)-(\d*)$/);

  if (!match) {
    return null;
  }

  const [, startText, endText] = match;
  const start = startText ? Number(startText) : 0;
  const end = endText ? Number(endText) : size - 1;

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

  if (lower.endsWith(".mp3")) {
    return "audio/mpeg";
  }

  if (lower.endsWith(".m4a") || lower.endsWith(".aac")) {
    return "audio/mp4";
  }

  if (lower.endsWith(".webm")) {
    return "video/webm";
  }

  if (lower.endsWith(".mov")) {
    return "video/quicktime";
  }

  if (lower.endsWith(".mp4")) {
    return "video/mp4";
  }

  return "application/octet-stream";
}
