import { describe, expect, it } from "vitest";

import {
  MAX_REFERENCE_AUDIO_BYTES,
  validateVoiceGenerationInput,
} from "@/lib/voice/validation";

function audioFile(size = 100, type = "audio/mpeg") {
  return new File([new Uint8Array(size)], "voice.mp3", { type });
}

describe("voice generation validation", () => {
  it("accepts a consented short message and audio reference", () => {
    expect(
      validateVoiceGenerationInput({
        text: "You have to study!",
        referenceAudio: audioFile(),
        consentConfirmed: true,
      }),
    ).toBeNull();
  });

  it("requires voice ownership or permission confirmation", () => {
    expect(
      validateVoiceGenerationInput({
        text: "Hello",
        referenceAudio: audioFile(),
        consentConfirmed: false,
      }),
    ).toMatch(/permission/i);
  });

  it("rejects oversized and unsupported files", () => {
    expect(
      validateVoiceGenerationInput({
        text: "Hello",
        referenceAudio: audioFile(MAX_REFERENCE_AUDIO_BYTES + 1),
        consentConfirmed: true,
      }),
    ).toMatch(/8 MB/i);

    expect(
      validateVoiceGenerationInput({
        text: "Hello",
        referenceAudio: audioFile(100, "text/plain"),
        consentConfirmed: true,
      }),
    ).toMatch(/MP3/i);
  });
});
