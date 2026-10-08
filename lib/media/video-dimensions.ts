import { z } from "zod";
const probeSchema = z
  .object({
    streams: z
      .array(
        z
          .object({
            codec_type: z.string(),
            width: z.number().optional(),
            height: z.number().optional(),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();
export function videoDimensionsFromProbe(value: unknown) {
  const probe = probeSchema.parse(value);
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  if (!video) return null;
  const width = video.width;
  const height = video.height;
  if (
    !width ||
    !height ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error("Could not inspect source video dimensions.");
  return { width, height };
}
