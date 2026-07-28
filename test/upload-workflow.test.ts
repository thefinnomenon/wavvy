import { describe, expect, it } from "vitest";

import {
  canTrimUploadSource,
  getUploadStep,
  isLinkedVideoProvider,
} from "@/lib/media/upload-workflow";

describe("upload workflow", () => {
  it("keeps linked video sources in trim while preview media is loading", () => {
    const canTrimSource = canTrimUploadSource({
      hasFilePreview: false,
      hasLinkedPreview: false,
      sourceProvider: "instagram",
      previewUnavailable: false,
    });

    expect(canTrimSource).toBe(true);
    expect(
      getUploadStep({
        showMediaStep: true,
        canTrimSource,
        isTrimConfirmed: false,
        sourceIsVideo: true,
        isCoverConfirmed: false,
      }),
    ).toBe("trim");
  });

  it("moves linked videos through cover before tags", () => {
    expect(isLinkedVideoProvider("tiktok")).toBe(true);
    expect(
      getUploadStep({
        showMediaStep: true,
        canTrimSource: true,
        isTrimConfirmed: true,
        sourceIsVideo: true,
        isCoverConfirmed: false,
      }),
    ).toBe("cover");
    expect(
      getUploadStep({
        showMediaStep: true,
        canTrimSource: true,
        isTrimConfirmed: true,
        sourceIsVideo: true,
        isCoverConfirmed: true,
      }),
    ).toBe("tags");
  });

  it("allows preview-unavailable sources to skip trim", () => {
    expect(
      canTrimUploadSource({
        hasFilePreview: false,
        hasLinkedPreview: false,
        sourceProvider: "instagram",
        previewUnavailable: true,
      }),
    ).toBe(false);
  });
});
