import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePrisma } from "@/lib/db/prisma";
import { isR2Configured } from "@/lib/env/server";
import {
  validateThumbnailCrop,
  validateThumbnailSecond,
  validateTrimRange,
} from "@/lib/media/trim";
import {
  DEFAULT_COVER_CROP_SIZE_RATIO,
  MAX_COVER_CROP_SIZE_RATIO,
  MIN_COVER_CROP_SIZE_RATIO,
} from "@/lib/media/thumbnail-crop";
import { mediaStorage } from "@/lib/storage/media-storage";
import { originalUploadKey } from "@/lib/storage/r2-keys";
import { validateUpload } from "@/lib/validation/upload";
import { getUploadActorForRequest } from "@/server/services/upload-access";

const createUploadIntentSchema = z.object({
  filename: z.string().min(1),
  contentType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  title: z.string().trim().min(1),
  description: z.string().trim().optional(),
  language: z.string().trim().default("und"),
  tags: z.array(z.string()).default([]),
  startSeconds: z.number().nonnegative().optional(),
  endSeconds: z.number().nonnegative().optional(),
  thumbnailSeconds: z.number().nonnegative().optional(),
  coverCropX: z.number().min(0).max(1).optional(),
  coverCropY: z.number().min(0).max(1).optional(),
  coverCropSize: z
    .number()
    .min(MIN_COVER_CROP_SIZE_RATIO)
    .max(MAX_COVER_CROP_SIZE_RATIO)
    .optional(),
});

export async function POST(request: Request) {
  const user = await getUploadActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Sign in to upload a Wavv." },
      { status: 401 },
    );
  }

  if (!isR2Configured()) {
    return NextResponse.json(
      {
        code: "R2_NOT_CONFIGURED",
        message:
          process.env.NODE_ENV === "production"
            ? "Cloudflare R2 is not configured."
            : "Local development stores uploads on this machine.",
      },
      { status: 503 },
    );
  }

  const parsed = createUploadIntentSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { message: "Invalid upload request." },
      { status: 400 },
    );
  }

  const validation = validateUpload({
    filename: parsed.data.filename,
    mimeType: parsed.data.contentType,
    sizeBytes: parsed.data.sizeBytes,
  });

  if (!validation.ok) {
    return NextResponse.json(
      { message: validation.errors.join(" ") },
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
    coverCropSize: parsed.data.coverCropSize,
  });

  if (cropError) {
    return NextResponse.json({ message: cropError }, { status: 400 });
  }

  const prisma = requirePrisma();
  const submission = await prisma.submission.create({
    data: {
      userId: user.id,
      type: "FILE_UPLOAD",
      status: "UPLOADING",
      submittedTitle: parsed.data.title,
      submittedDescription: parsed.data.description || null,
      submittedLanguage: parsed.data.language,
      submittedTags: parsed.data.tags,
      startSeconds: parsed.data.startSeconds,
      endSeconds: parsed.data.endSeconds,
      detectedProvider: parsed.data.contentType.startsWith("video/")
        ? "direct-video"
        : "direct-audio",
      inspectionResult: {
        filename: parsed.data.filename,
        mimeType: parsed.data.contentType,
        sizeBytes: parsed.data.sizeBytes,
        storage: "r2",
        thumbnailSeconds: parsed.data.thumbnailSeconds,
        thumbnailCrop:
          parsed.data.coverCropX === undefined ||
          parsed.data.coverCropY === undefined
            ? undefined
            : {
                x: parsed.data.coverCropX,
                y: parsed.data.coverCropY,
                size:
                  parsed.data.coverCropSize ?? DEFAULT_COVER_CROP_SIZE_RATIO,
              },
      },
    },
  });
  const objectKey = originalUploadKey({
    userId: user.id,
    submissionId: submission.id,
    filename: parsed.data.filename,
  });
  const upload = await mediaStorage.createUploadUrl({
    key: objectKey,
    contentType: parsed.data.contentType,
    contentLength: parsed.data.sizeBytes,
  });

  await prisma.submission.update({
    where: { id: submission.id },
    data: {
      originalObjectKey: objectKey,
    },
  });

  return NextResponse.json({
    submissionId: submission.id,
    objectKey,
    upload,
  });
}
