import { expect, it } from "vitest";
import { videoDimensionsFromProbe } from "@/lib/media/video-dimensions";
it("allows audio-only media to use a waveform cover", () => {
  expect(
    videoDimensionsFromProbe({
      streams: [{ codec_type: "audio", codec_name: "mp3" }],
    }),
  ).toBeNull();
});
it("keeps real video crop dimensions and rejects broken video metadata", () => {
  expect(
    videoDimensionsFromProbe({
      streams: [
        { codec_type: "audio" },
        { codec_type: "video", width: 1280, height: 720 },
      ],
    }),
  ).toEqual({ width: 1280, height: 720 });
  expect(() =>
    videoDimensionsFromProbe({
      streams: [{ codec_type: "video", width: 0, height: 720 }],
    }),
  ).toThrow("dimensions");
});
