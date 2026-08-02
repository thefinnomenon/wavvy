import type { SubmissionStatus } from "@prisma/client";

import { requirePrisma } from "@/lib/db/prisma";
import type { SubmissionStatusResponse } from "@/lib/submissions/status";

type SubmissionProgressInput = {
  id: string;
  status: SubmissionStatus;
  submittedTitle: string | null;
  wavv?: {
    slug: string;
    title: string;
    status: string;
  } | null;
};

export async function getOwnedSubmissionStatus(
  userId: string,
  submissionId: string,
) {
  const submission = await requirePrisma().submission.findFirst({
    relationLoadStrategy: "join",
    where: {
      id: submissionId,
      userId,
    },
    select: {
      id: true,
      status: true,
      submittedTitle: true,
      wavv: {
        select: {
          slug: true,
          title: true,
          status: true,
        },
      },
    },
  });

  if (!submission) {
    return null;
  }

  return buildSubmissionStatus({
    id: submission.id,
    status: submission.status,
    submittedTitle: submission.submittedTitle,
    wavv: submission.wavv,
  });
}

export function buildSubmissionStatus(
  input: SubmissionProgressInput,
): SubmissionStatusResponse {
  const title = input.wavv?.title ?? input.submittedTitle ?? "Your Wavv";
  const failed = input.status === "PROCESSING_FAILED";
  const completed =
    input.status === "PUBLISHED" &&
    input.wavv?.status === "PUBLISHED" &&
    Boolean(input.wavv.slug);

  if (completed && input.wavv) {
    return {
      submissionId: input.id,
      title,
      state: "completed",
      wavv: {
        slug: input.wavv.slug,
        title: input.wavv.title,
        url: `/wavvs/${input.wavv.slug}`,
      },
    };
  }

  if (failed) {
    return {
      submissionId: input.id,
      title,
      state: "failed",
      message:
        "We couldn't finish processing this Wavv. Try again or choose another clip.",
    };
  }

  return {
    submissionId: input.id,
    title,
    state: "processing",
  };
}
