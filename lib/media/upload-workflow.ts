export type UploadStep = "source" | "trim" | "cover" | "tags";

const linkedVideoProviders = new Set([
  "youtube",
  "tiktok",
  "instagram",
  "facebook",
  "twitter",
]);

export function isLinkedVideoProvider(provider: string | null) {
  return provider !== null && linkedVideoProviders.has(provider);
}

export function canTrimUploadSource(input: {
  hasFilePreview: boolean;
  hasLinkedPreview: boolean;
  sourceProvider: string | null;
  previewUnavailable: boolean;
}) {
  if (input.previewUnavailable) {
    return false;
  }

  return (
    input.hasFilePreview ||
    input.hasLinkedPreview ||
    input.sourceProvider === "direct-video" ||
    input.sourceProvider === "direct-audio" ||
    isLinkedVideoProvider(input.sourceProvider)
  );
}

export function getUploadStep(input: {
  showMediaStep: boolean;
  canTrimSource: boolean;
  isTrimConfirmed: boolean;
  sourceIsVideo: boolean;
  isCoverConfirmed: boolean;
}): UploadStep {
  if (!input.showMediaStep) {
    return "source";
  }

  if (!input.canTrimSource) {
    return "tags";
  }

  if (!input.isTrimConfirmed) {
    return "trim";
  }

  if (input.sourceIsVideo && !input.isCoverConfirmed) {
    return "cover";
  }

  return "tags";
}
