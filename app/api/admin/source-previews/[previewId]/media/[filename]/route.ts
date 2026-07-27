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

  const headers: HeadersInit = {};
  const range = request.headers.get("range");

  if (range) {
    headers.range = range;
  }

  const response = await fetch(await mediaStorage.getPrivateUrl(preview.objectKey), {
    headers,
  });

  if (!response.ok && response.status !== 206) {
    return NextResponse.json(
      { message: `Preview media could not be loaded: HTTP ${response.status}.` },
      { status: 502 },
    );
  }

  return new Response(response.body, {
    status: response.status,
    headers: mediaHeaders(response, preview.contentType, filename),
  });
}

function mediaHeaders(
  response: Response,
  contentType: string | null,
  filename: string,
) {
  const headers = new Headers();
  const passThrough = [
    "content-length",
    "content-range",
    "accept-ranges",
    "etag",
    "last-modified",
  ];

  for (const name of passThrough) {
    const value = response.headers.get(name);

    if (value) {
      headers.set(name, value);
    }
  }

  headers.set("content-type", contentType ?? contentTypeFor(filename));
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
