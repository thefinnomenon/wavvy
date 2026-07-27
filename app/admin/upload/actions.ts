"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { requirePrisma } from "@/lib/db/prisma";
import { detectMediaProvider } from "@/lib/media/source-adapters";
import {
  validateThumbnailCrop,
  validateThumbnailSecond,
  validateTrimRange,
} from "@/lib/media/trim";
import { validateUpload } from "@/lib/validation/upload";
import {
  canDownloadProvider,
  downloadSourceMedia,
} from "@/server/importers/media-downloader";
import { queueSubmissionProcessingPipeline } from "@/server/jobs/submission-pipeline";
import { getAdminActor } from "@/server/services/admin-access";
import { storeLocalUpload } from "@/server/uploads/local-upload-storage";

export type InternalUploadActionState = {
  status: "idle" | "success" | "error";
  message: string;
  submissionId?: string;
  jobCount?: number;
};

export async function createInternalUploadSubmission(
  _previousState: InternalUploadActionState,
  formData: FormData,
): Promise<InternalUploadActionState> {
  const user = await getAdminActor();

  if (!user) {
    return {
      status: "error",
      message: "Admin password is required.",
    };
  }

  const title = readString(formData, "title");
  const description = readString(formData, "description");
  const language = readString(formData, "language") || "und";
  const sourceUrl = readString(formData, "sourceUrl");
  const tags = parseTags(readString(formData, "tags"));
  const startSeconds = readOptionalNumber(formData, "startSeconds");
  const endSeconds = readOptionalNumber(formData, "endSeconds");
  const thumbnailSeconds = readOptionalNumber(formData, "thumbnailSeconds");
  const coverCropX = readOptionalNumber(formData, "coverCropX");
  const coverCropY = readOptionalNumber(formData, "coverCropY");
  const file = formData.get("mediaFile");

  if (!title) {
    return {
      status: "error",
      message: "Add a title before submitting.",
    };
  }

  const trimError = validateTrimRange({ startSeconds, endSeconds });

  if (trimError) {
    return {
      status: "error",
      message: trimError,
    };
  }

  const thumbnailError = validateThumbnailSecond({
    thumbnailSeconds,
    startSeconds,
    endSeconds,
  });

  if (thumbnailError) {
    return {
      status: "error",
      message: thumbnailError,
    };
  }

  const cropError = validateThumbnailCrop({ coverCropX, coverCropY });

  if (cropError) {
    return {
      status: "error",
      message: cropError,
    };
  }

  if (file instanceof File && file.size > 0) {
    return createFileSubmission({
      file,
      title,
      description,
      language,
      tags,
      startSeconds,
      endSeconds,
      thumbnailSeconds,
      coverCropX,
      coverCropY,
      userId: user.id,
    });
  }

  if (sourceUrl) {
    return createUrlSubmission({
      sourceUrl,
      title,
      description,
      language,
      tags,
      startSeconds,
      endSeconds,
      thumbnailSeconds,
      coverCropX,
      coverCropY,
      userId: user.id,
    });
  }

  return {
    status: "error",
    message: "Upload a media file or paste a supported source link.",
  };
}

async function createFileSubmission(input: {
  file: File;
  title: string;
  description: string;
  language: string;
  tags: string[];
  startSeconds?: number;
  endSeconds?: number;
  thumbnailSeconds?: number;
  coverCropX?: number;
  coverCropY?: number;
  userId: string;
}): Promise<InternalUploadActionState> {
  const validation = validateUpload({
    filename: input.file.name,
    mimeType: input.file.type || "application/octet-stream",
    sizeBytes: input.file.size,
  });

  if (!validation.ok) {
    return {
      status: "error",
      message: validation.errors.join(" "),
    };
  }

  const prisma = requirePrisma();
  const submission = await prisma.submission.create({
    data: {
      userId: input.userId,
      type: "FILE_UPLOAD",
      status: "UPLOADING",
      submittedTitle: input.title,
      submittedDescription: input.description || null,
      submittedLanguage: input.language,
      submittedTags: input.tags,
      startSeconds: input.startSeconds,
      endSeconds: input.endSeconds,
      detectedProvider: input.file.type.startsWith("video/")
        ? "direct-video"
        : "direct-audio",
      inspectionResult: {
        filename: input.file.name,
        mimeType: input.file.type,
        sizeBytes: input.file.size,
        thumbnailSeconds: input.thumbnailSeconds,
        thumbnailCrop: thumbnailCrop(input),
      },
    },
  });

  const stored = await storeLocalUpload({
    submissionId: submission.id,
    file: input.file,
  });

  const updated = await prisma.submission.update({
    where: { id: submission.id },
    data: {
      status: "PROCESSING",
      originalObjectKey: stored.objectKey,
      inspectionResult: {
        filename: input.file.name,
        mimeType: input.file.type,
        sizeBytes: input.file.size,
        localPath: stored.absolutePath,
        thumbnailSeconds: input.thumbnailSeconds,
        thumbnailCrop: thumbnailCrop(input),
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
      startSeconds: input.startSeconds,
      endSeconds: input.endSeconds,
    },
    thumbnail: {
      seconds: input.thumbnailSeconds,
      crop: thumbnailCrop(input),
    },
    metadata: {
      title: input.title,
      description: input.description,
      language: input.language,
      tags: input.tags,
    },
  });

  revalidatePath("/admin/submissions");
  revalidatePath("/admin/jobs");

  return {
    status: "success",
    message: "Submitted for publishing.",
    submissionId: updated.id,
    jobCount,
  };
}

async function createUrlSubmission(input: {
  sourceUrl: string;
  title: string;
  description: string;
  language: string;
  tags: string[];
  startSeconds?: number;
  endSeconds?: number;
  thumbnailSeconds?: number;
  coverCropX?: number;
  coverCropY?: number;
  userId: string;
}): Promise<InternalUploadActionState> {
  let parsed: URL;

  try {
    parsed = await parseSourceUrl(input.sourceUrl);
  } catch {
    return {
      status: "error",
      message: "Paste a valid http or https URL.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      status: "error",
      message: "Only http and https source links are supported.",
    };
  }

  const provider = detectMediaProvider(parsed.href);

  if (!canDownloadProvider(provider)) {
    return {
      status: "error",
      message: `No downloader is available for ${provider} URLs.`,
    };
  }

  const prisma = requirePrisma();
  const submission = await prisma.submission.create({
    data: {
      userId: input.userId,
      type: "MEDIA_URL",
      sourceUrl: parsed.href,
      detectedProvider: provider,
      status: "IMPORTING",
      submittedTitle: input.title,
      submittedDescription: input.description || null,
      submittedLanguage: input.language,
      submittedTags: input.tags,
      startSeconds: input.startSeconds,
      endSeconds: input.endSeconds,
      inspectionResult: {
        provider,
        sourceUrl: parsed.href,
        acquisition:
          "Downloading public media without browser cookies or access-control bypass.",
        thumbnailSeconds: input.thumbnailSeconds,
        thumbnailCrop: thumbnailCrop(input),
      },
    },
  });

  let downloaded: Awaited<ReturnType<typeof downloadSourceMedia>>;

  try {
    downloaded = await downloadSourceMedia({
      submissionId: submission.id,
      url: parsed.href,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Media download failed.";

    await prisma.submission.update({
      where: { id: submission.id },
      data: {
        status: "IMPORT_FAILED",
        errorCode: "DOWNLOAD_FAILED",
        errorMessage: message,
      },
    });

    revalidatePath("/admin/submissions");
    revalidatePath("/admin/jobs");

    return {
      status: "error",
      message,
      submissionId: submission.id,
    };
  }

  const updated = await prisma.submission.update({
    where: { id: submission.id },
    data: {
      status: "PROCESSING",
      originalObjectKey: downloaded.objectKey,
      inspectionResult: {
        provider,
        sourceUrl: parsed.href,
        filename: downloaded.filename,
        sizeBytes: downloaded.sizeBytes,
        contentType: downloaded.contentType,
        localPath: downloaded.absolutePath,
        downloader: downloaded.downloader,
        thumbnailSeconds: input.thumbnailSeconds,
        thumbnailCrop: thumbnailCrop(input),
      },
    },
  });

  const jobCount = await queueSubmissionProcessingPipeline({
    prisma,
    submission: updated,
    source: {
      kind: "download",
      provider,
      url: parsed.href,
      objectKey: downloaded.objectKey,
    },
    trim: {
      startSeconds: input.startSeconds,
      endSeconds: input.endSeconds,
    },
    thumbnail: {
      seconds: input.thumbnailSeconds,
      crop: thumbnailCrop(input),
    },
    metadata: {
      title: input.title,
      description: input.description,
      language: input.language,
      tags: input.tags,
    },
  });

  revalidatePath("/admin/submissions");
  revalidatePath("/admin/jobs");

  return {
    status: "success",
    message: "Submitted for publishing.",
    submissionId: updated.id,
    jobCount,
  };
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

function thumbnailCrop(input: { coverCropX?: number; coverCropY?: number }) {
  if (input.coverCropX === undefined || input.coverCropY === undefined) {
    return undefined;
  }

  return {
    x: input.coverCropX,
    y: input.coverCropY,
  };
}

function parseTags(input: string) {
  return input
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 12);
}
