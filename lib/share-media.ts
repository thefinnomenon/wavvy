export type MediaKind = "audio" | "video";

export type MediaFileSpec = {
  url: string;
  filename: string;
  mimeType: string;
  extension: string;
};

export type MediaFileDiagnostics = {
  url: string;
  filename: string;
  declaredMimeType: string;
  serverContentType: string | null;
  size: number;
  extension: string;
  loadedAt: string;
  warnings: string[];
};

export type LoadedMediaFile = {
  file: File;
  diagnostics: MediaFileDiagnostics;
};

export type MediaLoadState =
  | {
      status: "idle" | "loading";
      file: null;
      diagnostics: null;
      error: null;
    }
  | {
      status: "ready";
      file: File;
      diagnostics: MediaFileDiagnostics;
      error: null;
    }
  | {
      status: "error";
      file: null;
      diagnostics: MediaFileDiagnostics | null;
      error: string;
    };

export type ShareCapabilityInput = {
  hasShare: boolean;
  hasCanShare: boolean;
  canShareResult: boolean | null;
  hasFile: boolean;
  status: MediaLoadState["status"];
};

export type ShareCapabilityDecision = {
  enabled: boolean;
  reason: string;
};

export const mediaSpecs = {
  audio: {
    filename: "wavvy-reaction.mp3",
    mimeType: "audio/mpeg",
    extension: ".mp3",
  },
  video: {
    filename: "wavvy-reaction.mp4",
    mimeType: "video/mp4",
    extension: ".mp4",
  },
} as const satisfies Record<MediaKind, Omit<MediaFileSpec, "url">>;

export async function loadShareableMediaFile(
  spec: MediaFileSpec,
): Promise<LoadedMediaFile> {
  const response = await fetch(spec.url, {
    cache: "force-cache",
  });
  const serverContentType = response.headers.get("content-type");

  if (!response.ok) {
    throw new Error(`Media preload failed: HTTP ${response.status}`);
  }

  const blob = await response.blob();
  const warnings = validateLoadedMedia(spec, serverContentType, blob.size);

  if (blob.size <= 0) {
    throw new Error("Media preload failed: empty file.");
  }

  const file = new File([blob], spec.filename, {
    type: spec.mimeType,
  });

  const diagnostics = {
    url: spec.url,
    filename: spec.filename,
    declaredMimeType: file.type,
    serverContentType,
    size: file.size,
    extension: spec.extension,
    loadedAt: new Date().toISOString(),
    warnings,
  };

  if (process.env.NODE_ENV === "development") {
    console.info("[wavvy:media]", diagnostics);
  }

  return {
    file,
    diagnostics,
  };
}

export function validateLoadedMedia(
  spec: MediaFileSpec,
  serverContentType: string | null,
  size: number,
) {
  const warnings: string[] = [];

  if (!spec.filename.endsWith(spec.extension)) {
    warnings.push(`Filename does not end with ${spec.extension}.`);
  }

  if (size <= 0) {
    warnings.push("File is empty.");
  }

  if (serverContentType && !serverContentType.includes(spec.mimeType)) {
    warnings.push(
      `Server content type is ${serverContentType}, expected ${spec.mimeType}.`,
    );
  }

  return warnings;
}

export function getShareCapabilityDecision(
  input: ShareCapabilityInput,
): ShareCapabilityDecision {
  if (input.status === "idle") {
    return {
      enabled: false,
      reason: "Media file is unavailable.",
    };
  }

  if (input.status === "loading") {
    return {
      enabled: false,
      reason: "Media file is still preloading.",
    };
  }

  if (!input.hasShare) {
    return {
      enabled: false,
      reason: "navigator.share is unavailable.",
    };
  }

  if (!input.hasFile || input.status === "error") {
    return {
      enabled: false,
      reason: "Media file is not ready.",
    };
  }

  if (!input.hasCanShare) {
    return {
      enabled: false,
      reason: "navigator.canShare is unavailable for file checks.",
    };
  }

  if (!input.canShareResult) {
    return {
      enabled: false,
      reason: "The browser rejected this file type for native sharing.",
    };
  }

  return {
    enabled: true,
    reason: "Ready to share.",
  };
}

export async function shareFile(file: File) {
  if (!navigator.share) {
    throw new Error("navigator.share is unavailable.");
  }

  await navigator.share({
    files: [file],
  });
}

export function formatShareError(error: unknown) {
  if (error instanceof DOMException) {
    return `${error.name}: ${error.message}`;
  }

  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }

  return `ShareError: ${String(error)}`;
}

export function isShareDismissalError(error: unknown) {
  if (error instanceof DOMException || error instanceof Error) {
    const name = error.name.toLowerCase();
    const message = error.message.toLowerCase();

    return (
      name === "aborterror" ||
      message.includes("abort") ||
      message.includes("cancel")
    );
  }

  return false;
}
