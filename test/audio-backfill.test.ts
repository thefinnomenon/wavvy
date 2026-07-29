import { afterEach, describe, expect, it, vi } from "vitest";

import {
  inferMajorAudioTags,
  normalizeTranscript,
  titleFromTranscript,
} from "@/lib/ai/audio-backfill";
import { transcribeAudio, transcriptionPrompt } from "@/lib/ai/transcription";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("audio transcript backfill helpers", () => {
  it("normalizes transcript whitespace", () => {
    expect(normalizeTranscript("  Hello,\n   world!  ")).toBe("Hello, world!");
  });

  it("keeps generated titles within 20 characters", () => {
    expect(
      titleFromTranscript("This is a considerably longer transcript"),
    ).toBe("This is a…");
    expect(titleFromTranscript("12345678901234567890")).toHaveLength(20);
  });

  it("drops a leading sound annotation from a generated title", () => {
    expect(titleFromTranscript("[laughter] That was unexpected")).toBe(
      "That was unexpected",
    );
  });

  it("adds laugh and funny for detected laughter", () => {
    expect(
      inferMajorAudioTags({
        transcript: "[Laughter] I cannot believe that happened.",
      }),
    ).toEqual(["laugh", "funny"]);
  });

  it("can infer several supported major categories without duplicates", () => {
    expect(
      inferMajorAudioTags({
        title: "Victory",
        transcript: "[Crowd cheering] [Applause] [Music]",
      }),
    ).toEqual(["applause", "celebration", "music"]);
  });

  it("recognizes common non-speech effects from their title", () => {
    expect(
      inferMajorAudioTags({
        title: "Airhorn 5",
        transcript: "[No speech detected]",
      }),
    ).toEqual(["sound-effect"]);
  });

  it("uses a supplied title only as an optional transcription hint", () => {
    expect(transcriptionPrompt("  Surprise  ")).toContain(
      'existing source title is "Surprise"',
    );
    expect(transcriptionPrompt()).not.toContain("existing source title");
  });

  it("normalizes the transcription returned by the provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ text: "  Hello,\n world!  " }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      transcribeAudio({
        apiKey: "test-api-key",
        bytes: new Uint8Array([1, 2, 3]),
        fileName: "audio.mp3",
        contentType: "audio/mpeg",
      }),
    ).resolves.toBe("Hello, world!");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
