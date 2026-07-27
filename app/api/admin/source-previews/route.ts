import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePrisma } from "@/lib/db/prisma";
import { canonicalSourceUrl } from "@/lib/media/canonical-source-url";
import { detectMediaProvider } from "@/lib/media/source-adapters";
import { canDownloadProvider } from "@/server/importers/media-downloader";
import { triggerSubmissionCloudRunJob } from "@/server/jobs/cloud-run-trigger";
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

  const originalUrl = parsed.data.url;
  const sourceUrl = canonicalSourceUrl(originalUrl);
  const provider = detectMediaProvider(sourceUrl);

  if (!canDownloadProvider(provider)) {
    return NextResponse.json(
      { message: `No preview downloader is available for ${provider} URLs.` },
      { status: 400 },
    );
  }

  const prisma = requirePrisma();
  const preview = await prisma.sourcePreview.create({
    data: {
      userId: user.id,
      originalUrl,
      canonicalUrl: sourceUrl,
      provider,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      metadata: {
        lifecyclePrefix: "tmp/previews/",
        lifecycleExpiresAfterDays: 1,
      },
    },
  });

  try {
    const trigger = await triggerSubmissionCloudRunJob({
      sourcePreviewId: preview.id,
    });

    if (!trigger.triggered) {
      throw new Error("Cloud Run preview processing is not configured.");
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Preview processing could not be started.";

    await prisma.sourcePreview.update({
      where: { id: preview.id },
      data: {
        status: "FAILED",
        errorCode: "CLOUD_RUN_TRIGGER_FAILED",
        errorMessage: message,
      },
    });

    return NextResponse.json({ message }, { status: 502 });
  }

  return NextResponse.json(
    {
      previewId: preview.id,
      provider,
      status: preview.status,
    },
    { status: 202 },
  );
}
