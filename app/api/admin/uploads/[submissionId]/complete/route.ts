import { recordQueuedSubmission } from "@/server/services/analytics";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";

import { requirePrisma } from "@/lib/db/prisma";
import { LEGACY_COVER_CROP_SIZE_RATIO } from "@/lib/media/thumbnail-crop";
import { queueSubmissionProcessingPipeline } from "@/server/jobs/submission-pipeline";
import { getUploadActorForRequest } from "@/server/services/upload-access";

type RouteContext = {
  params: Promise<{
    submissionId: string;
  }>;
};

export async function POST(request: Request, context: RouteContext) {
  const user = await getUploadActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Sign in to complete an upload." },
      { status: 401 },
    );
  }

  const { submissionId } = await context.params;
  const prisma = requirePrisma();
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, userId: user.id },
    include: {
      jobs: {
        where: {
          type: "PROCESS_SUBMISSION",
        },
        select: {
          id: true,
        },
      },
    },
  });

  if (!submission) {
    return NextResponse.json(
      { message: "Submission was not found." },
      { status: 404 },
    );
  }

  if (submission.type !== "FILE_UPLOAD" || !submission.originalObjectKey) {
    return NextResponse.json(
      { message: "Submission is not waiting for an uploaded source object." },
      { status: 409 },
    );
  }

  if (
    submission.status !== "UPLOADING" &&
    submission.status !== "UPLOADED" &&
    submission.status !== "PROCESSING"
  ) {
    return NextResponse.json(
      { message: `Submission is ${submission.status}.` },
      { status: 409 },
    );
  }

  const updated = await prisma.submission.update({
    where: { id: submission.id },
    data: {
      status: "PROCESSING",
      inspectionResult: {
        ...jsonObject(submission.inspectionResult),
        uploadCompletedAt: new Date().toISOString(),
      },
    },
  });
  const inspectionResult = jsonObject(updated.inspectionResult);
  const thumbnailSeconds =
    typeof inspectionResult.thumbnailSeconds === "number"
      ? inspectionResult.thumbnailSeconds
      : undefined;
  const thumbnailCrop = jsonObject(inspectionResult.thumbnailCrop ?? null);
  const thumbnailCropX =
    typeof thumbnailCrop.x === "number" ? thumbnailCrop.x : undefined;
  const thumbnailCropY =
    typeof thumbnailCrop.y === "number" ? thumbnailCrop.y : undefined;
  const thumbnailCropSize =
    typeof thumbnailCrop.size === "number" ? thumbnailCrop.size : undefined;
  const existingJobCount = submission.jobs.length;
  const jobCount =
    existingJobCount > 0
      ? existingJobCount
      : await queueSubmissionProcessingPipeline({
          prisma,
          submission: updated,
          source: {
            kind: "upload",
            provider: updated.detectedProvider,
            objectKey: updated.originalObjectKey,
          },
          trim: {
            startSeconds: updated.startSeconds ?? undefined,
            endSeconds: updated.endSeconds ?? undefined,
          },
          thumbnail: {
            seconds: thumbnailSeconds,
            crop:
              thumbnailCropX === undefined || thumbnailCropY === undefined
                ? undefined
                : {
                    x: thumbnailCropX,
                    y: thumbnailCropY,
                    size: thumbnailCropSize ?? LEGACY_COVER_CROP_SIZE_RATIO,
                  },
          },
          metadata: {
            title: updated.submittedTitle ?? "Untitled Wavv",
            description: updated.submittedDescription ?? "",
            language: updated.submittedLanguage ?? "und",
            tags: updated.submittedTags,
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

function jsonObject(value: Prisma.JsonValue | null): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}
