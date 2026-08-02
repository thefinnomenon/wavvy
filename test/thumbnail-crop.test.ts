import { describe, expect, it } from "vitest";

import {
  coverCropFromCornerDrag,
  coverCropSizeFromPinch,
  coverCropWidthRatio,
  DEFAULT_COVER_CROP_SIZE_RATIO,
  effectiveCoverCropSizeRatio,
  LEGACY_COVER_CROP_SIZE_RATIO,
  thumbnailCropRect,
} from "@/lib/media/thumbnail-crop";

describe("thumbnail crop sizing", () => {
  it("uses a large default square for portrait media", () => {
    expect(
      thumbnailCropRect({
        dimensions: { width: 1080, height: 1920 },
        cropX: 0.5,
        cropY: 0.5,
        sizeRatio: DEFAULT_COVER_CROP_SIZE_RATIO,
      }),
    ).toEqual({
      size: 864,
      x: 108,
      y: 528,
    });
  });

  it("keeps crop size normalized to the largest possible square", () => {
    expect(
      coverCropWidthRatio({
        dimensions: { width: 1080, height: 1920 },
        sizeRatio: DEFAULT_COVER_CROP_SIZE_RATIO,
      }),
    ).toBe(DEFAULT_COVER_CROP_SIZE_RATIO);

    expect(
      coverCropWidthRatio({
        dimensions: { width: 1920, height: 1080 },
        sizeRatio: DEFAULT_COVER_CROP_SIZE_RATIO,
      }),
    ).toBe(0.45);
  });

  it("keeps the legacy fallback available for older submissions", () => {
    expect(
      effectiveCoverCropSizeRatio({
        fallbackSizeRatio: LEGACY_COVER_CROP_SIZE_RATIO,
      }),
    ).toBe(LEGACY_COVER_CROP_SIZE_RATIO);
  });

  it("scales the crop from a two-finger pinch", () => {
    expect(
      coverCropSizeFromPinch({
        startSizeRatio: 0.5,
        startDistance: 100,
        currentDistance: 160,
      }),
    ).toBe(0.8);

    expect(
      coverCropSizeFromPinch({
        startSizeRatio: 0.8,
        startDistance: 100,
        currentDistance: 20,
      }),
    ).toBe(0.25);
  });

  it("keeps the current crop size when pinch geometry is invalid", () => {
    expect(
      coverCropSizeFromPinch({
        startSizeRatio: 0.6,
        startDistance: 0,
        currentDistance: 150,
      }),
    ).toBe(0.6);
  });

  it("anchors the opposite corner during a corner drag", () => {
    expect(
      coverCropFromCornerDrag({
        area: { left: 0, top: 0, width: 100, height: 100 },
        anchor: { x: 90, y: 90 },
        pointer: { x: 30, y: 30 },
        directionX: -1,
        directionY: -1,
      }),
    ).toEqual({
      sizeRatio: 0.6,
      centerX: 60,
      centerY: 60,
    });
  });

  it("clamps a resized crop inside the source frame", () => {
    expect(
      thumbnailCropRect({
        dimensions: { width: 1080, height: 1920 },
        cropX: 1,
        cropY: 0,
        sizeRatio: 0.8,
      }),
    ).toEqual({
      size: 864,
      x: 216,
      y: 0,
    });
  });

  it("preserves the previous source-width crop for queued legacy work", () => {
    expect(
      thumbnailCropRect({
        dimensions: { width: 1920, height: 1080 },
        cropX: 0.5,
        cropY: 0.5,
        fallbackSizeRatio: LEGACY_COVER_CROP_SIZE_RATIO,
        sizeBasis: "source-width",
      }),
    ).toEqual({
      size: 806,
      x: 557,
      y: 137,
    });
  });
});
