import { describe, expect, it } from "vitest";

import {
  validateThumbnailCrop,
  validateThumbnailSecond,
  validateTrimRange,
} from "@/lib/media/trim";

describe("trim range validation", () => {
  it("allows an unset trim range", () => {
    expect(validateTrimRange({})).toBeNull();
    expect(validateTrimRange({ startSeconds: 1 })).toBeNull();
    expect(validateTrimRange({ endSeconds: 5 })).toBeNull();
  });

  it("requires trim end to be after trim start", () => {
    expect(
      validateTrimRange({ startSeconds: 4, endSeconds: 4 }),
    ).toMatchInlineSnapshot(`"Trim end must be after trim start."`);
    expect(
      validateTrimRange({ startSeconds: 4, endSeconds: 3.9 }),
    ).toMatchInlineSnapshot(`"Trim end must be after trim start."`);
  });

  it("requires trim selections to be at least 1 second", () => {
    expect(validateTrimRange({ startSeconds: 2, endSeconds: 3 })).toBeNull();
    expect(
      validateTrimRange({ startSeconds: 2, endSeconds: 2.9 }),
    ).toMatchInlineSnapshot(`"Trim selection must be at least 1 second."`);
  });

  it("caps trim selections at 10 seconds", () => {
    expect(validateTrimRange({ startSeconds: 2, endSeconds: 12 })).toBeNull();
    expect(
      validateTrimRange({ startSeconds: 1.1, endSeconds: 11.1000000001 }),
    ).toBeNull();
    expect(
      validateTrimRange({ startSeconds: 2, endSeconds: 12.1 }),
    ).toMatchInlineSnapshot(`"Trim selection must be 10 seconds or less."`);
  });
});

describe("thumbnail second validation", () => {
  it("allows unset thumbnails and thumbnails inside the trim range", () => {
    expect(
      validateThumbnailSecond({ startSeconds: 2, endSeconds: 8 }),
    ).toBeNull();
    expect(
      validateThumbnailSecond({
        thumbnailSeconds: 2,
        startSeconds: 2,
        endSeconds: 8,
      }),
    ).toBeNull();
    expect(
      validateThumbnailSecond({
        thumbnailSeconds: 8,
        startSeconds: 2,
        endSeconds: 8,
      }),
    ).toBeNull();
  });

  it("rejects thumbnails outside the trim range", () => {
    expect(
      validateThumbnailSecond({
        thumbnailSeconds: 1.9,
        startSeconds: 2,
        endSeconds: 8,
      }),
    ).toMatchInlineSnapshot(`"Thumbnail must be inside the trim selection."`);
    expect(
      validateThumbnailSecond({
        thumbnailSeconds: 8.1,
        startSeconds: 2,
        endSeconds: 8,
      }),
    ).toMatchInlineSnapshot(`"Thumbnail must be inside the trim selection."`);
  });
});

describe("thumbnail crop validation", () => {
  it("allows unset and normalized crop coordinates", () => {
    expect(validateThumbnailCrop({})).toBeNull();
    expect(validateThumbnailCrop({ coverCropX: 0, coverCropY: 0 })).toBeNull();
    expect(
      validateThumbnailCrop({
        coverCropX: 0.5,
        coverCropY: 1,
        coverCropSize: 0.8,
      }),
    ).toBeNull();
  });

  it("rejects incomplete or out-of-range crop coordinates", () => {
    expect(validateThumbnailCrop({ coverCropX: 0.5 })).toMatchInlineSnapshot(
      `"Cover crop Y must be between 0 and 1."`,
    );
    expect(
      validateThumbnailCrop({ coverCropX: -0.1, coverCropY: 0.5 }),
    ).toMatchInlineSnapshot(`"Cover crop X must be between 0 and 1."`);
    expect(
      validateThumbnailCrop({ coverCropX: 0.5, coverCropY: 1.1 }),
    ).toMatchInlineSnapshot(`"Cover crop Y must be between 0 and 1."`);
    expect(
      validateThumbnailCrop({
        coverCropX: 0.5,
        coverCropY: 0.5,
        coverCropSize: 0.2,
      }),
    ).toMatchInlineSnapshot(`"Cover crop size must be between 0.25 and 1."`);
  });
});
