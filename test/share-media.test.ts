import { describe, expect, it } from "vitest";

import {
  formatShareError,
  getShareCapabilityDecision,
  isShareDismissalError,
  validateLoadedMedia,
} from "@/lib/share-media";

describe("share capability decisions", () => {
  it("requires navigator.share", () => {
    expect(
      getShareCapabilityDecision({
        hasShare: false,
        hasCanShare: true,
        canShareResult: true,
        hasFile: true,
        status: "ready",
      }),
    ).toMatchObject({
      enabled: false,
      reason: "navigator.share is unavailable.",
    });
  });

  it("disables unavailable media without calling it loading", () => {
    expect(
      getShareCapabilityDecision({
        hasShare: true,
        hasCanShare: true,
        canShareResult: null,
        hasFile: false,
        status: "idle",
      }),
    ).toMatchObject({
      enabled: false,
      reason: "Media file is unavailable.",
    });
  });

  it("enables sharing only when canShare accepts the file", () => {
    expect(
      getShareCapabilityDecision({
        hasShare: true,
        hasCanShare: true,
        canShareResult: true,
        hasFile: true,
        status: "ready",
      }).enabled,
    ).toBe(true);
  });

  it("formats DOMException errors with the original name", () => {
    expect(
      formatShareError(new DOMException("No activation", "NotAllowedError")),
    ).toBe("NotAllowedError: No activation");
  });

  it("treats native share cancellation as a dismissal", () => {
    expect(isShareDismissalError(new DOMException("", "AbortError"))).toBe(
      true,
    );
    expect(isShareDismissalError(new Error("Share canceled"))).toBe(true);
    expect(
      isShareDismissalError(
        new DOMException("No activation", "NotAllowedError"),
      ),
    ).toBe(false);
  });

  it("surfaces MIME mismatches without blocking file creation", () => {
    expect(
      validateLoadedMedia(
        {
          url: "/media/demo-reaction.mp3",
          filename: "wavvy-reaction.mp3",
          mimeType: "audio/mpeg",
          extension: ".mp3",
        },
        "text/plain",
        100,
      ),
    ).toContain("Server content type is text/plain, expected audio/mpeg.");
  });
});
