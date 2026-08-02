import type { Prisma, PrismaClient, Submission } from "@prisma/client";

import { triggerSubmissionCloudRunJob } from "@/server/jobs/cloud-run-trigger";
import { processingJobType } from "@/server/jobs/pipeline";

export type QueueSubmissionPipelineInput = {
  prisma: PrismaClient;
  submission: Submission;
  source: {
    kind: "upload" | "url" | "download";
    provider?: string | null;
    objectKey?: string | null;
    url?: string | null;
  };
  trim: {
    startSeconds?: number;
    endSeconds?: number;
  };
  thumbnail: {
    seconds?: number;
    crop?: {
      x: number;
      y: number;
      size: number;
    };
  };
  metadata: {
    title: string;
    description?: string;
    language?: string;
    tags: string[];
  };
};

export async function queueSubmissionProcessingPipeline({
  prisma,
  submission,
  source,
  trim,
  thumbnail,
  metadata,
}: QueueSubmissionPipelineInput) {
  const input = {
    submissionId: submission.id,
    source,
    trim,
    thumbnail,
    metadata,
    generatedVideoTemplate: "wavv-placeholder-square",
  } satisfies Prisma.InputJsonValue;

  const existing = await prisma.processingJob.findFirst({
    where: {
      submissionId: submission.id,
      type: processingJobType,
      status: {
        in: ["QUEUED", "RUNNING"],
      },
    },
    select: {
      id: true,
    },
  });

  if (existing) {
    return 1;
  }

  await prisma.processingJob.create({
    data: {
      type: processingJobType,
      status: "QUEUED",
      submissionId: submission.id,
      input,
    },
  });

  try {
    const trigger = await triggerSubmissionCloudRunJob({
      submissionId: submission.id,
    });

    if (trigger.triggered) {
      console.info(
        `Triggered Cloud Run processing for submission ${submission.id}${
          trigger.operationName ? ` (${trigger.operationName})` : ""
        }.`,
      );
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Cloud Run trigger failed.";

    console.error(
      `Failed to trigger Cloud Run processing for submission ${submission.id}: ${message}`,
    );

    throw error;
  }

  return 1;
}
