import {
  MAX_COVER_CROP_SIZE_RATIO,
  MIN_COVER_CROP_SIZE_RATIO,
} from "@/lib/media/thumbnail-crop";

export const MAX_TRIM_SECONDS = 10;
export const MIN_TRIM_SECONDS = 1;
const TRIM_VALIDATION_EPSILON_SECONDS = 0.001;

export function validateTrimRange(input: {
  startSeconds?: number;
  endSeconds?: number;
}) {
  if (input.startSeconds === undefined || input.endSeconds === undefined) {
    return null;
  }

  if (input.endSeconds <= input.startSeconds) {
    return "Trim end must be after trim start.";
  }

  const durationSeconds = input.endSeconds - input.startSeconds;

  if (durationSeconds < MIN_TRIM_SECONDS - TRIM_VALIDATION_EPSILON_SECONDS) {
    return `Trim selection must be at least ${MIN_TRIM_SECONDS} second.`;
  }

  if (durationSeconds > MAX_TRIM_SECONDS + TRIM_VALIDATION_EPSILON_SECONDS) {
    return `Trim selection must be ${MAX_TRIM_SECONDS} seconds or less.`;
  }

  return null;
}

export function validateThumbnailSecond(input: {
  thumbnailSeconds?: number;
  startSeconds?: number;
  endSeconds?: number;
}) {
  if (input.thumbnailSeconds === undefined) {
    return null;
  }

  if (
    input.startSeconds !== undefined &&
    input.thumbnailSeconds < input.startSeconds
  ) {
    return "Thumbnail must be inside the trim selection.";
  }

  if (
    input.endSeconds !== undefined &&
    input.thumbnailSeconds > input.endSeconds
  ) {
    return "Thumbnail must be inside the trim selection.";
  }

  return null;
}

export function validateThumbnailCrop(input: {
  coverCropX?: number;
  coverCropY?: number;
  coverCropSize?: number;
}) {
  if (
    input.coverCropX === undefined &&
    input.coverCropY === undefined &&
    input.coverCropSize === undefined
  ) {
    return null;
  }

  if (!isNormalizedCropCoordinate(input.coverCropX)) {
    return "Cover crop X must be between 0 and 1.";
  }

  if (!isNormalizedCropCoordinate(input.coverCropY)) {
    return "Cover crop Y must be between 0 and 1.";
  }

  if (
    input.coverCropSize !== undefined &&
    (!Number.isFinite(input.coverCropSize) ||
      input.coverCropSize < MIN_COVER_CROP_SIZE_RATIO ||
      input.coverCropSize > MAX_COVER_CROP_SIZE_RATIO)
  ) {
    return `Cover crop size must be between ${MIN_COVER_CROP_SIZE_RATIO} and ${MAX_COVER_CROP_SIZE_RATIO}.`;
  }

  return null;
}

function isNormalizedCropCoordinate(value?: number) {
  return (
    value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1
  );
}
