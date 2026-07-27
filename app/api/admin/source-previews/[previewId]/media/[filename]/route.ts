import path from "node:path";
import { NextResponse } from "next/server";

import { requirePrisma } from "@/lib/db/prisma";
import { mediaStorage } from "@/lib/storage/media-storage";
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

  if (filename !== path.basename(filename)) {
    return NextResponse.json(
      { message: "Invalid preview path." },
      { status: 400 },
    );
  }

  const preview = await requirePrisma().sourcePreview.findUnique({
    where: { id: previewId },
  });

  if (
    !preview ||
    preview.userId !== user.id ||
    preview.status !== "READY" ||
    !preview.objectKey ||
    preview.filename !== filename
  ) {
    return NextResponse.json({ message: "Preview not found." }, { status: 404 });
  }

  const range = request.headers.get("range");

  try {
    const object = await mediaStorage.getObject({
      key: preview.objectKey,
      range,
    });

    return new Response(object.body, {
      status: object.contentRange ? 206 : 200,
      headers: mediaHeaders(object, preview.contentType, filename),
    });
  } catch (error) {
    return NextResponse.json(
      {
        message: `Preview media could not be loaded: ${
          error instanceof Error ? error.message : "R2 read failed"
        }.`,
      },
      { status: 502 },
    );
  }
}

function mediaHeaders(
  object: Awaited<ReturnType<typeof mediaStorage.getObject>>,
  contentType: string | null,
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

  headers.set(
    "content-type",
    contentType ?? object.contentType ?? contentTypeFor(filename),
  );
  headers.set("cache-control", "private, max-age=300");

  return headers;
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
