import type { SubmissionStatus } from "@prisma/client";

const allowedTransitions: Record<SubmissionStatus, SubmissionStatus[]> = {
  DRAFT: ["UPLOADING", "IMPORT_PENDING", "ARCHIVED"],
  UPLOADING: ["UPLOADED", "PROCESSING_FAILED"],
  UPLOADED: ["PROCESSING", "READY_FOR_REVIEW"],
  IMPORT_PENDING: ["IMPORTING", "IMPORT_FAILED"],
  IMPORTING: ["PROCESSING", "IMPORT_FAILED"],
  IMPORT_FAILED: ["NEEDS_CHANGES", "ARCHIVED"],
  PROCESSING: ["READY_FOR_REVIEW", "PUBLISHED", "PROCESSING_FAILED"],
  PROCESSING_FAILED: ["NEEDS_CHANGES", "ARCHIVED"],
  READY_FOR_REVIEW: ["NEEDS_CHANGES", "APPROVED", "REJECTED"],
  NEEDS_CHANGES: ["DRAFT", "REJECTED", "ARCHIVED"],
  APPROVED: ["PUBLISHED", "READY_FOR_REVIEW"],
  PUBLISHED: ["ARCHIVED"],
  REJECTED: ["ARCHIVED"],
  ARCHIVED: [],
};

export function canTransitionSubmission(
  from: SubmissionStatus,
  to: SubmissionStatus,
) {
  return allowedTransitions[from].includes(to);
}
