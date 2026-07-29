import { z } from "zod";

import { languageTagSchema } from "@/lib/language-tag";

export const generatedWavvMetadataSchema = z.object({
  title: z.string().min(1),
  transcript: z.string().optional(),
  description: z.string().min(1),
  language: languageTagSchema,
  categorySuggestions: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  searchAliases: z.array(z.string()).default([]),
  emotions: z.array(z.string()).default([]),
  conversationalIntents: z.array(z.string()).default([]),
  situations: z.array(z.string()).default([]),
  speakerGuess: z.string().optional(),
  sourceGuess: z.string().optional(),
  moderationFlags: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1).default(0.5),
});

export type GeneratedWavvMetadata = z.infer<typeof generatedWavvMetadataSchema>;

export type WavvMetadataInput = {
  title?: string;
  transcript?: string;
  description?: string;
  sourceUrl?: string;
  sourcePlatform?: string;
  language?: string;
  tags?: string[];
};

export interface WavvMetadataGenerator {
  generate(input: WavvMetadataInput): Promise<GeneratedWavvMetadata>;
}

export const notConfiguredMetadataGenerator: WavvMetadataGenerator = {
  async generate(input) {
    return generatedWavvMetadataSchema.parse({
      title: input.title ?? "Untitled Wavv",
      transcript: input.transcript,
      description:
        input.description ??
        "Metadata generation is not configured yet. Review manually.",
      language: input.language ?? "und",
      tags: input.tags ?? [],
      confidence: 0,
    });
  },
};
