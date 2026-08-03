import type { ProcessingJobType } from "@prisma/client";

export type ProcessingStage = {
  type: Exclude<ProcessingJobType, "PROCESS_SUBMISSION" | "IMPORT_COLLECTION">;
  label: string;
};

export const processingJobType =
  "PROCESS_SUBMISSION" satisfies ProcessingJobType;

export const processingPipelineSteps = [
  {
    type: "ACQUIRE_SOURCE",
    label: "Acquire source media",
  },
  {
    type: "VALIDATE_SOURCE",
    label: "Validate source media",
  },
  {
    type: "INSPECT_MEDIA",
    label: "Inspect duration and codecs",
  },
  { type: "TRIM_MEDIA", label: "Apply requested trim" },
  {
    type: "ENCODE_AUDIO",
    label: "Encode standardized MP3",
  },
  {
    type: "GENERATE_THUMBNAILS",
    label: "Create cover image",
  },
  {
    type: "ENCODE_VIDEO",
    label: "Generate MP4 sharing derivative",
  },
  { type: "TRANSCRIBE", label: "Transcribe speech" },
  {
    type: "GENERATE_METADATA",
    label: "Suggest metadata",
  },
  {
    type: "DETECT_DUPLICATES",
    label: "Detect likely duplicates",
  },
] satisfies ProcessingStage[];

export const implementedProcessingSteps = processingPipelineSteps
  .filter((stage) =>
    [
      "ACQUIRE_SOURCE",
      "VALIDATE_SOURCE",
      "INSPECT_MEDIA",
      "TRIM_MEDIA",
      "ENCODE_AUDIO",
      "GENERATE_THUMBNAILS",
      // ENCODE_VIDEO is intentionally inactive. Keep the stage and worker
      // implementation for a future explicit social-video export.
      "TRANSCRIBE",
      "GENERATE_METADATA",
    ].includes(stage.type),
  )
  .map((stage) => stage.type);
