import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { detectMediaProvider } from "@/lib/media/source-adapters";
import {
  canDownloadProvider,
  downloadSourceMedia,
} from "@/server/importers/media-downloader";
import { getAdminActorForRequest } from "@/server/services/admin-access";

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

  const provider = detectMediaProvider(parsed.data.url);

  if (
    process.env.VERCEL &&
    provider !== "direct-audio" &&
    provider !== "direct-video"
  ) {
    return NextResponse.json(
      {
        code: "PREVIEW_UNAVAILABLE",
        message:
          "Linked previews are processed in Cloud Run in production. Submit the source and it will publish after processing.",
      },
      { status: 501 },
    );
  }

  if (!canDownloadProvider(provider)) {
    return NextResponse.json(
      { message: `No preview downloader is available for ${provider} URLs.` },
      { status: 400 },
    );
  }

  const previewId = randomUUID();

  try {
    const downloaded = await downloadSourceMedia({
      submissionId: `preview-${previewId}`,
      url: parsed.data.url,
    });

    return NextResponse.json({
      previewId,
      provider,
      filename: downloaded.filename,
      title: downloaded.title,
      sizeBytes: downloaded.sizeBytes,
      contentType:
        downloaded.contentType ?? contentTypeFor(downloaded.filename),
      mediaUrl: `/api/admin/source-previews/${previewId}/media/${encodeURIComponent(downloaded.filename)}`,
    });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "Preview could not be downloaded.",
      },
      { status: 502 },
    );
  }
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
