export const DEFAULT_COVER_CROP_SIZE_RATIO = 0.8;
export const LEGACY_COVER_CROP_SIZE_RATIO = 0.42;
export const MIN_COVER_CROP_SIZE_RATIO = 0.25;
export const MAX_COVER_CROP_SIZE_RATIO = 1;

export type MediaDimensions = {
  width: number;
  height: number;
};

export function effectiveCoverCropSizeRatio(input: {
  sizeRatio?: number;
  fallbackSizeRatio?: number;
}) {
  return clampNumber(
    input.sizeRatio ?? input.fallbackSizeRatio ?? DEFAULT_COVER_CROP_SIZE_RATIO,
    MIN_COVER_CROP_SIZE_RATIO,
    MAX_COVER_CROP_SIZE_RATIO,
  );
}

export function coverCropWidthRatio(input: {
  dimensions?: MediaDimensions | null;
  sizeRatio?: number;
  fallbackSizeRatio?: number;
}) {
  const sizeRatio = effectiveCoverCropSizeRatio(input);
  if (
    !input.dimensions ||
    input.dimensions.width <= 0 ||
    input.dimensions.height <= 0
  ) {
    return sizeRatio;
  }

  return (
    (Math.min(input.dimensions.width, input.dimensions.height) /
      input.dimensions.width) *
    sizeRatio
  );
}

export function coverCropSizeFromPinch(input: {
  startSizeRatio: number;
  startDistance: number;
  currentDistance: number;
}) {
  if (
    !Number.isFinite(input.startDistance) ||
    input.startDistance <= 0 ||
    !Number.isFinite(input.currentDistance) ||
    input.currentDistance <= 0
  ) {
    return effectiveCoverCropSizeRatio({
      sizeRatio: input.startSizeRatio,
    });
  }

  return effectiveCoverCropSizeRatio({
    sizeRatio:
      input.startSizeRatio * (input.currentDistance / input.startDistance),
  });
}

export function coverCropFromCornerDrag(input: {
  area: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  anchor: {
    x: number;
    y: number;
  };
  pointer: {
    x: number;
    y: number;
  };
  directionX: -1 | 1;
  directionY: -1 | 1;
}) {
  const sizeBase = Math.min(input.area.width, input.area.height);

  if (!Number.isFinite(sizeBase) || sizeBase <= 0) {
    return null;
  }

  const areaRight = input.area.left + input.area.width;
  const areaBottom = input.area.top + input.area.height;
  const horizontalLimit =
    input.directionX < 0
      ? input.anchor.x - input.area.left
      : areaRight - input.anchor.x;
  const verticalLimit =
    input.directionY < 0
      ? input.anchor.y - input.area.top
      : areaBottom - input.anchor.y;
  const maxSizePixels = Math.max(
    1,
    Math.min(
      sizeBase * MAX_COVER_CROP_SIZE_RATIO,
      horizontalLimit,
      verticalLimit,
    ),
  );
  const minSizePixels = Math.min(
    sizeBase * MIN_COVER_CROP_SIZE_RATIO,
    maxSizePixels,
  );
  const desiredSizePixels =
    (Math.abs(input.pointer.x - input.anchor.x) +
      Math.abs(input.pointer.y - input.anchor.y)) /
    2;
  const sizePixels = clampNumber(
    desiredSizePixels,
    minSizePixels,
    maxSizePixels,
  );

  return {
    sizeRatio: sizePixels / sizeBase,
    centerX: input.anchor.x + input.directionX * (sizePixels / 2),
    centerY: input.anchor.y + input.directionY * (sizePixels / 2),
  };
}

export function thumbnailCropRect(input: {
  dimensions: MediaDimensions;
  cropX: number;
  cropY: number;
  sizeRatio?: number;
  fallbackSizeRatio?: number;
  sizeBasis?: "max-square" | "source-width";
}) {
  const sizeRatio = effectiveCoverCropSizeRatio(input);
  const sizeBase =
    input.sizeBasis === "source-width"
      ? input.dimensions.width
      : Math.min(input.dimensions.width, input.dimensions.height);
  const sourceSize = Math.max(
    1,
    Math.floor(
      Math.min(
        input.dimensions.width,
        input.dimensions.height,
        sizeBase * sizeRatio,
      ),
    ),
  );
  const cropX = clampNumber(input.cropX, 0, 1);
  const cropY = clampNumber(input.cropY, 0, 1);

  return {
    size: sourceSize,
    x: Math.floor(
      clampNumber(
        cropX * input.dimensions.width - sourceSize / 2,
        0,
        input.dimensions.width - sourceSize,
      ),
    ),
    y: Math.floor(
      clampNumber(
        cropY * input.dimensions.height - sourceSize / 2,
        0,
        input.dimensions.height - sourceSize,
      ),
    ),
  };
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}
