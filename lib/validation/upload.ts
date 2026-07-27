import { z } from "zod";

const acceptedAudioTypes = [
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/aac",
];
const acceptedVideoTypes = ["video/mp4", "video/quicktime", "video/webm"];
const acceptedExtensions = [".mp3", ".m4a", ".aac", ".mp4", ".mov", ".webm"];
export const MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
export const MAX_UPLOAD_SIZE_MB = Math.round(MAX_UPLOAD_BYTES / 1024 / 1024);

export const uploadValidationInputSchema = z.object({
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  durationSeconds: z.number().positive().optional(),
});

export type UploadValidationInput = z.infer<typeof uploadValidationInputSchema>;

export function validateUpload(input: UploadValidationInput) {
  const parsed = uploadValidationInputSchema.parse(input);
  const extension = parsed.filename.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  const errors: string[] = [];

  if (!extension || !acceptedExtensions.includes(extension)) {
    errors.push("Unsupported file extension.");
  }

  if (
    !acceptedAudioTypes.includes(parsed.mimeType) &&
    !acceptedVideoTypes.includes(parsed.mimeType)
  ) {
    errors.push("Unsupported MIME type.");
  }

  if (parsed.sizeBytes > MAX_UPLOAD_BYTES) {
    errors.push(`File is larger than ${MAX_UPLOAD_SIZE_MB} MB.`);
  }

  if (parsed.durationSeconds && parsed.durationSeconds > 60 * 5) {
    errors.push("Media is longer than 5 minutes.");
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}
