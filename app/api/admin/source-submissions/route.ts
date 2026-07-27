import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePrisma } from "@/lib/db/prisma";
import { canonicalSourceUrl } from "@/lib/media/canonical-source-url";
import {
  detectMediaProvider,
  type MediaProvider,
} from "@/lib/media/source-adapters";
import {
  validateThumbnailCrop,
  validateThumbnailSecond,
  validateTrimRange,
} from "@/lib/media/trim";
import { queueSubmissionProcessingPipeline } from "@/server/jobs/submission-pipeline";
import { getAdminActorForRequest } from "@/server/services/admin-access";

const createSourceSubmissionSchema = z.object({
  sourceUrl: z.string().trim().min(1),
  sourcePreviewId: z.string().trim().optional(),
  title: z.string().trim().min(1),
  tags: z.array(z.string()).default([]),
  startSeconds: z.number().nonnegative().optional(),
  endSeconds: z.number().nonnegative().optional(),
  thumbnailSeconds: z.number().nonnegative().optional(),
  coverCropX: z.number().min(0).max(1).optional(),
  coverCropY: z.number().min(0).max(1).optional(),
});

export async function POST(request: Request) {
  const user = await getAdminActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Admin password is required." },
      { status: 403 },
    );
  }

  const parsed = createSourceSubmissionSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { message: "Invalid source submission." },
      { status: 400 },
    );
  }

  let sourceUrl: URL;

  try {
    sourceUrl = await parseSourceUrl(parsed.data.sourceUrl);
    sourceUrl = new URL(canonicalSourceUrl(sourceUrl.href));
  } catch {
    return NextResponse.json(
      { message: "Paste a valid http or https URL." },
      { status: 400 },
    );
  }

  if (sourceUrl.protocol !== "http:" && sourceUrl.protocol !== "https:") {
    return NextResponse.json(
      { message: "Only http and https source links are supported." },
      { status: 400 },
    );
  }

  const provider = detectMediaProvider(sourceUrl.href);

  if (!canSubmitProvider(provider)) {
    return NextResponse.json(
      { message: `No downloader is available for ${provider} URLs.` },
      { status: 400 },
    );
  }

  const trimError = validateTrimRange({
    startSeconds: parsed.data.startSeconds,
    endSeconds: parsed.data.endSeconds,
  });

  if (trimError) {
    return NextResponse.json({ message: trimError }, { status: 400 });
  }

  const thumbnailError = validateThumbnailSecond({
    thumbnailSeconds: parsed.data.thumbnailSeconds,
    startSeconds: parsed.data.startSeconds,
    endSeconds: parsed.data.endSeconds,
  });

  if (thumbnailError) {
    return NextResponse.json({ message: thumbnailError }, { status: 400 });
  }

  const cropError = validateThumbnailCrop({
    coverCropX: parsed.data.coverCropX,
    coverCropY: parsed.data.coverCropY,
  });

  if (cropError) {
    return NextResponse.json({ message: cropError }, { status: 400 });
  }

  const prisma = requirePrisma();
  const sourcePreview = parsed.data.sourcePreviewId
    ? await prisma.sourcePreview.findUnique({
        where: { id: parsed.data.sourcePreviewId },
      })
    : null;

  if (parsed.data.sourcePreviewId) {
    if (
      !sourcePreview ||
      sourcePreview.userId !== user.id ||
      sourcePreview.status !== "READY" ||
      !sourcePreview.objectKey
    ) {
      return NextResponse.json(
        { message: "Source preview is not ready." },
        { status: 400 },
      );
    }

    if (sourcePreview.canonicalUrl !== sourceUrl.href) {
      return NextResponse.json(
        { message: "Source preview does not match this source URL." },
        { status: 400 },
      );
    }
  }

  const crop = thumbnailCrop(parsed.data);
  const submission = await prisma.submission.create({
    data: {
      userId: user.id,
      sourcePreviewId: sourcePreview?.id,
      type: "MEDIA_URL",
      sourceUrl: sourceUrl.href,
      originalObjectKey: sourcePreview?.objectKey,
      detectedProvider: provider,
      status: "PROCESSING",
      submittedTitle: parsed.data.title,
      submittedDescription: null,
      submittedLanguage: "und",
      submittedTags: parsed.data.tags,
      startSeconds: parsed.data.startSeconds,
      endSeconds: parsed.data.endSeconds,
      inspectionResult: {
        provider,
        sourceUrl: sourceUrl.href,
        sourcePreviewId: sourcePreview?.id,
        acquisition:
          sourcePreview?.objectKey
            ? "Worker reuses the temporary preview source object."
            : "Worker downloads public media without browser cookies or access-control bypass.",
        thumbnailSeconds: parsed.data.thumbnailSeconds,
        thumbnailCrop: crop,
      },
    },
  });
  const jobCount = await queueSubmissionProcessingPipeline({
    prisma,
    submission,
    source: {
      kind: sourcePreview?.objectKey ? "download" : "url",
      provider,
      objectKey: sourcePreview?.objectKey,
      url: sourceUrl.href,
    },
    trim: {
      startSeconds: parsed.data.startSeconds,
      endSeconds: parsed.data.endSeconds,
    },
    thumbnail: {
      seconds: parsed.data.thumbnailSeconds,
      crop,
    },
    metadata: {
      title: parsed.data.title,
      description: "",
      language: "und",
      tags: parsed.data.tags,
    },
  });

  revalidatePath("/admin/submissions");
  revalidatePath("/admin/jobs");

  return NextResponse.json({
    submissionId: submission.id,
    status: submission.status,
    jobCount,
  });
}

async function parseSourceUrl(input: string) {
  if (!input.startsWith("/")) {
    return new URL(input);
  }

  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");

  if (!host) {
    throw new Error("A host is required for relative source URLs.");
  }

  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (process.env.NODE_ENV === "production" ? "https" : "http");

  return new URL(input, `${protocol}://${host}`);
}

function canSubmitProvider(provider: MediaProvider) {
  return (
    provider === "direct-audio" ||
    provider === "direct-video" ||
    provider === "youtube" ||
    provider === "tiktok" ||
    provider === "facebook" ||
    provider === "twitter" ||
    provider === "instagram"
  );
}

function thumbnailCrop(input: { coverCropX?: number; coverCropY?: number }) {
  if (input.coverCropX === undefined || input.coverCropY === undefined) {
    return undefined;
  }

  return {
    x: input.coverCropX,
    y: input.coverCropY,
  };
}
