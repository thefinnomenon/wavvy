import { recordQueuedSubmission } from "@/server/services/analytics";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { requirePrisma } from "@/lib/db/prisma";
import {
  validateThumbnailCrop,
  validateThumbnailSecond,
  validateTrimRange,
} from "@/lib/media/trim";
import { DEFAULT_COVER_CROP_SIZE_RATIO } from "@/lib/media/thumbnail-crop";
import { validateUpload } from "@/lib/validation/upload";
import { queueSubmissionProcessingPipeline } from "@/server/jobs/submission-pipeline";
import { getUploadActorForRequest } from "@/server/services/upload-access";
import { storeLocalUpload } from "@/server/uploads/local-upload-storage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await getUploadActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Sign in to upload a Wavv." },
      { status: 401 },
    );
  }

  const formData = await request.formData();
  const file = formData.get("mediaFile");

  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json(
      { message: "Choose an audio or video file before submitting." },
      { status: 400 },
    );
  }

  const title = readString(formData, "title");
  const tags = parseTags(readString(formData, "tags"));
  const startSeconds = readOptionalNumber(formData, "startSeconds");
  const endSeconds = readOptionalNumber(formData, "endSeconds");
  const thumbnailSeconds = readOptionalNumber(formData, "thumbnailSeconds");
  const coverCropX = readOptionalNumber(formData, "coverCropX");
  const coverCropY = readOptionalNumber(formData, "coverCropY");
  const coverCropSize = readOptionalNumber(formData, "coverCropSize");

  if (!title) {
    return NextResponse.json(
      { message: "Add a title before submitting." },
      { status: 400 },
    );
  }

  const validation = validateUpload({
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    sizeBytes: file.size,
  });

  if (!validation.ok) {
    return NextResponse.json(
      { message: validation.errors.join(" ") },
      { status: 400 },
    );
  }

  const trimError = validateTrimRange({ startSeconds, endSeconds });

  if (trimError) {
    return NextResponse.json({ message: trimError }, { status: 400 });
  }

  const thumbnailError = validateThumbnailSecond({
    thumbnailSeconds,
    startSeconds,
    endSeconds,
  });

  if (thumbnailError) {
    return NextResponse.json({ message: thumbnailError }, { status: 400 });
  }

  const cropError = validateThumbnailCrop({
    coverCropX,
    coverCropY,
    coverCropSize,
  });

  if (cropError) {
    return NextResponse.json({ message: cropError }, { status: 400 });
  }

  const prisma = requirePrisma();
  const crop = thumbnailCrop({ coverCropX, coverCropY, coverCropSize });
  const submission = await prisma.submission.create({
    data: {
      userId: user.id,
      type: "FILE_UPLOAD",
      status: "UPLOADING",
      submittedTitle: title,
      submittedDescription: null,
      submittedLanguage: "und",
      submittedTags: tags,
      startSeconds,
      endSeconds,
      detectedProvider: file.type.startsWith("video/")
        ? "direct-video"
        : "direct-audio",
      inspectionResult: {
        filename: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storage: "local",
        thumbnailSeconds,
        thumbnailCrop: crop,
      },
    },
  });
  const stored = await storeLocalUpload({
    submissionId: submission.id,
    file,
  });
  const updated = await prisma.submission.update({
    where: { id: submission.id },
    data: {
      status: "PROCESSING",
      originalObjectKey: stored.objectKey,
      inspectionResult: {
        filename: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storage: "local",
        localPath: stored.absolutePath,
        thumbnailSeconds,
        thumbnailCrop: crop,
      },
    },
  });
  const jobCount = await queueSubmissionProcessingPipeline({
    prisma,
    submission: updated,
    source: {
      kind: "upload",
      provider: updated.detectedProvider,
      objectKey: stored.objectKey,
    },
    trim: {
      startSeconds,
      endSeconds,
    },
    thumbnail: {
      seconds: thumbnailSeconds,
      crop,
    },
    metadata: {
      title,
      description: "",
      language: "und",
      tags,
    },
  });

  recordQueuedSubmission(request, user.id, updated.id);

  revalidatePath("/admin/submissions");
  revalidatePath("/admin/jobs");

  return NextResponse.json({
    submissionId: updated.id,
    status: updated.status,
    jobCount,
  });
}

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function readOptionalNumber(formData: FormData, key: string) {
  const value = readString(formData, key);

  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseTags(input: string) {
  return input.split(",").reduce<string[]>((tags, value) => {
    const tag = value.trim().toLowerCase();

    if (!tag || tags.includes(tag) || tags.length >= 12) {
      return tags;
    }

    return [...tags, tag];
  }, []);
}

function thumbnailCrop(input: {
  coverCropX?: number;
  coverCropY?: number;
  coverCropSize?: number;
}) {
  if (input.coverCropX === undefined || input.coverCropY === undefined) {
    return undefined;
  }

  return {
    x: input.coverCropX,
    y: input.coverCropY,
    size: input.coverCropSize ?? DEFAULT_COVER_CROP_SIZE_RATIO,
  };
}
