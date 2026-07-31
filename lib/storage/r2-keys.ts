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

export function tempPreviewSourceKey(input: {
  userId: string;
  previewId: string;
  filename: string;
}) {
  return `tmp/previews/${sanitizePathSegment(input.userId)}/${sanitizePathSegment(input.previewId)}/${sanitizeFilename(input.filename)}`;
}

export function localPreviewSourceDirectory(input: {
  userId: string;
  previewId: string;
}) {
  return `previews/${sanitizePathSegment(input.userId)}/${sanitizePathSegment(input.previewId)}`;
}

export function isPreviewObjectKeyForUser(objectKey: string, userId: string) {
  if (!objectKey || objectKey.includes("..") || objectKey.includes("\\")) {
    return false;
  }

  const safeUserId = sanitizePathSegment(userId);
  return (
    objectKey.startsWith(`tmp/previews/${safeUserId}/`) ||
    objectKey.startsWith(`local/imports/previews/${safeUserId}/`)
  );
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

function sanitizePathSegment(value: string) {
  const sanitized = value
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!sanitized) {
    throw new Error("Storage path segments must contain letters or numbers.");
  }

  return sanitized;
}

function sanitizeFilename(filename: string) {
  return filename
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}
