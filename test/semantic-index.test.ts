import { describe, expect, it } from "vitest";

import {
  cosineSimilarity,
  isSemanticTranscriptEligible,
  lexicalSearchBonus,
  semanticMetadataSchema,
  semanticMetadataSystemPrompt,
  semanticSearchDocument,
} from "@/lib/ai/semantic-index";

describe("semantic index helpers", () => {
  it("calculates cosine similarity", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("boosts exact and partial lexical matches", () => {
    expect(lexicalSearchBonus("airhorn", ["Airhorn"])).toBe(0.25);
    expect(lexicalSearchBonus("air", ["Airhorn sound"])).toBe(0.12);
  });

  it("builds one searchable document from useful metadata", () => {
    const document = semanticSearchDocument({
      title: "Are you KGB?",
      transcript: "Are you KGB?",
      summary: "A suspicious question about someone's identity.",
      tags: [],
      emotions: ["suspicious"],
      intents: ["question"],
      aliases: ["are you a spy"],
      situations: ["questioning someone's identity"],
    });

    expect(document).toContain("Search aliases: are you a spy");
    expect(document).toContain("Use when: questioning someone's identity");
  });

  it("does not classify ordinary dialogue as a sound effect", () => {
    expect(semanticMetadataSystemPrompt).toContain(
      "Never use sound-effect for ordinary spoken dialogue",
    );
  });

  it("skips placeholder transcripts while retaining explicit audio events", () => {
    expect(isSemanticTranscriptEligible("[No speech detected]")).toBe(false);
    expect(isSemanticTranscriptEligible("No audible speech.")).toBe(false);
    expect(isSemanticTranscriptEligible("   ")).toBe(false);
    expect(isSemanticTranscriptEligible("[music]")).toBe(true);
    expect(isSemanticTranscriptEligible("[laughter]")).toBe(true);
    expect(isSemanticTranscriptEligible("[No speech detected] [music]")).toBe(
      true,
    );
  });

  it("accepts BCP-47 language tags beyond the original language list", () => {
    const baseMetadata = {
      summary: "A short Japanese exclamation.",
      tags: [],
      emotions: [],
      intents: [],
      searchAliases: [],
      situations: [],
    };

    expect(
      semanticMetadataSchema.parse({ ...baseMetadata, language: "ja" })
        .language,
    ).toBe("ja");
    expect(
      semanticMetadataSchema.parse({
        ...baseMetadata,
        language: "zh-Hant",
      }).language,
    ).toBe("zh-Hant");
    expect(() =>
      semanticMetadataSchema.parse({
        ...baseMetadata,
        language: "Japanese",
      }),
    ).toThrow();
  });
});
