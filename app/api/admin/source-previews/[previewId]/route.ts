import { NextResponse } from "next/server";

import { requirePrisma } from "@/lib/db/prisma";
import { getAdminActorForRequest } from "@/server/services/admin-access";

type RouteContext = {
  params: Promise<{
    previewId: string;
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

  const { previewId } = await context.params;
  const preview = await requirePrisma().sourcePreview.findUnique({
    where: { id: previewId },
  });

  if (!preview || preview.userId !== user.id) {
    return NextResponse.json({ message: "Preview not found." }, { status: 404 });
  }

  if (preview.status === "FAILED") {
    return NextResponse.json({
      previewId: preview.id,
      provider: preview.provider,
      status: preview.status,
      message: preview.errorMessage ?? "Preview processing failed.",
    });
  }

  if (preview.status !== "READY" || !preview.objectKey || !preview.filename) {
    return NextResponse.json({
      previewId: preview.id,
      provider: preview.provider,
      status: preview.status,
    });
  }

  return NextResponse.json({
    previewId: preview.id,
    provider: preview.provider,
    status: preview.status,
    filename: preview.filename,
    title: preview.title,
    sizeBytes: preview.sizeBytes,
    durationSeconds: preview.durationSeconds,
    contentType: preview.contentType ?? contentTypeFor(preview.filename),
    sourceUrl: preview.canonicalUrl,
    mediaUrl: `/api/admin/source-previews/${preview.id}/media/${encodeURIComponent(preview.filename)}`,
  });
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
