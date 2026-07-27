export function originalUploadKey(input: {
  userId: string;
  submissionId: string;
  filename: string;
}) {
  return `uploads/originals/${input.userId}/${input.submissionId}/${sanitizeFilename(input.filename)}`;
}

export function processingSourceKey(submissionId: string, extension: string) {
  return `processing/${submissionId}/source.${stripDot(extension)}`;
}

export function tempPreviewSourceKey(previewId: string, filename: string) {
  return `tmp/previews/${previewId}/${sanitizeFilename(filename)}`;
}

export function wavvDerivativeKey(
  wavvId: string,
  derivative: "audio" | "video" | "thumbnail" | "metadata",
) {
  const extensionByDerivative = {
    audio: "mp3",
    video: "mp4",
    thumbnail: "webp",
    metadata: "json",
  } satisfies Record<typeof derivative, string>;

  return `wavvs/${wavvId}/${derivative}.${extensionByDerivative[derivative]}`;
}

function stripDot(extension: string) {
  return extension.replace(/^\./, "");
}

function sanitizeFilename(filename: string) {
  return filename
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}
