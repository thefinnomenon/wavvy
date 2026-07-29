import { createHash } from "node:crypto";

import { z } from "zod";

import { languageTagPattern, languageTagSchema } from "@/lib/language-tag";
import { normalizeSearch } from "@/lib/normalize-search";

export const semanticMetadataSchema = z.object({
  summary: z.string().min(1).max(240),
  language: languageTagSchema,
  tags: z
    .array(
      z.enum([
        "laugh",
        "funny",
        "applause",
        "celebration",
        "scream",
        "shock",
        "crying",
        "sad",
        "angry",
        "music",
        "sound-effect",
        "animal",
      ]),
    )
    .max(5),
  emotions: z
    .array(
      z.enum([
        "amused",
        "angry",
        "confused",
        "excited",
        "happy",
        "neutral",
        "sad",
        "scared",
        "shocked",
        "suspicious",
      ]),
    )
    .max(3),
  intents: z
    .array(
      z.enum([
        "agreement",
        "celebration",
        "disbelief",
        "greeting",
        "insult",
        "question",
        "rejection",
        "reaction",
        "request",
        "sound-effect",
        "warning",
      ]),
    )
    .max(3),
  searchAliases: z.array(z.string().min(1).max(80)).max(5),
  situations: z.array(z.string().min(1).max(120)).max(3),
});

export type SemanticMetadata = z.infer<typeof semanticMetadataSchema>;

export const defaultMetadataModel = "gpt-5.6-luna";
export const defaultEmbeddingModel = "text-embedding-3-small";
export const defaultEmbeddingDimensions = 512;
export const semanticMetadataSystemPrompt =
  "Create conservative search metadata for a short shareable audio clip. The title and existing tags are hints and may be wrong. Do not invent a speaker, source, quote, event, emotion, or context. Return the transcript language as a BCP-47 tag such as en, ja, pt-BR, or zh-Hant, and use und when it cannot be determined. Aliases should be phrases a person might search for. Situations should describe when someone would send the clip. Return few high-confidence values, using empty arrays when uncertain. Event tags such as laugh, applause, scream, crying, music, animal, and sound-effect require explicit evidence in the transcript, such as a square-bracket event label. Never use sound-effect for ordinary spoken dialogue merely because the recording is a short soundboard clip.";

const semanticMetadataJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "summary",
    "language",
    "tags",
    "emotions",
    "intents",
    "searchAliases",
    "situations",
  ],
  properties: {
    summary: { type: "string", minLength: 1, maxLength: 240 },
    language: {
      type: "string",
      minLength: 2,
      maxLength: 35,
      pattern: languageTagPattern,
      description:
        "BCP-47 language tag inferred from the transcript, or und when uncertain.",
    },
    tags: {
      type: "array",
      maxItems: 5,
      items: {
        type: "string",
        enum: [
          "laugh",
          "funny",
          "applause",
          "celebration",
          "scream",
          "shock",
          "crying",
          "sad",
          "angry",
          "music",
          "sound-effect",
          "animal",
        ],
      },
    },
    emotions: {
      type: "array",
      maxItems: 3,
      items: {
        type: "string",
        enum: [
          "amused",
          "angry",
          "confused",
          "excited",
          "happy",
          "neutral",
          "sad",
          "scared",
          "shocked",
          "suspicious",
        ],
      },
    },
    intents: {
      type: "array",
      maxItems: 3,
      items: {
        type: "string",
        enum: [
          "agreement",
          "celebration",
          "disbelief",
          "greeting",
          "insult",
          "question",
          "rejection",
          "reaction",
          "request",
          "sound-effect",
          "warning",
        ],
      },
    },
    searchAliases: {
      type: "array",
      maxItems: 5,
      items: { type: "string", minLength: 1, maxLength: 80 },
    },
    situations: {
      type: "array",
      maxItems: 3,
      items: { type: "string", minLength: 1, maxLength: 120 },
    },
  },
} as const;

const noSpeechTranscriptPattern =
  /^\s*\[?\s*no(?:\s+audible)?\s+speech(?:\s+detected)?\s*\]?\s*[.!]?\s*$/i;

export function isSemanticTranscriptEligible(transcript: string) {
  const normalized = transcript.replace(/\s+/g, " ").trim();

  return normalized.length > 0 && !noSpeechTranscriptPattern.test(normalized);
}

export async function generateSemanticMetadata(input: {
  apiKey: string;
  model?: string;
  title: string;
  transcript: string;
  currentTags: string[];
  sourceName?: string | null;
}) {
  const model = input.model?.trim() || defaultMetadataModel;
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      store: false,
      reasoning: { effort: "none" },
      input: [
        {
          role: "system",
          content: semanticMetadataSystemPrompt,
        },
        {
          role: "user",
          content: JSON.stringify({
            title: input.title,
            transcript: input.transcript,
            currentTags: input.currentTags,
            sourceName: input.sourceName,
          }),
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "wavv_semantic_metadata",
          strict: true,
          schema: semanticMetadataJsonSchema,
        },
      },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const body = (await response.json()) as {
    error?: { message?: unknown };
    output?: Array<{
      content?: Array<{ type?: string; text?: unknown }>;
    }>;
  };

  if (!response.ok) {
    throw new Error(
      typeof body.error?.message === "string"
        ? body.error.message
        : `Metadata generation failed with HTTP ${response.status}.`,
    );
  }

  const text = body.output
    ?.flatMap((item) => item.content ?? [])
    .find((item) => item.type === "output_text")?.text;

  if (typeof text !== "string") {
    throw new Error("Metadata generation did not return structured text.");
  }

  return {
    metadata: semanticMetadataSchema.parse(JSON.parse(text)),
    model,
  };
}

export async function createEmbedding(input: {
  apiKey: string;
  text: string;
  model?: string;
  dimensions?: number;
}) {
  const model = input.model?.trim() || defaultEmbeddingModel;
  const dimensions = input.dimensions ?? defaultEmbeddingDimensions;
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: input.text,
      dimensions,
      encoding_format: "float",
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const body = (await response.json()) as {
    error?: { message?: unknown };
    data?: Array<{ embedding?: unknown }>;
  };

  if (!response.ok) {
    throw new Error(
      typeof body.error?.message === "string"
        ? body.error.message
        : `Embedding generation failed with HTTP ${response.status}.`,
    );
  }

  const embedding = z
    .array(z.number())
    .length(dimensions)
    .parse(body.data?.[0]?.embedding);

  return { embedding, model, dimensions };
}

export function semanticSearchDocument(input: {
  title: string;
  transcript: string;
  summary: string;
  tags: string[];
  emotions: string[];
  intents: string[];
  aliases: string[];
  situations: string[];
  sourceName?: string | null;
}) {
  return [
    `Title: ${input.title}`,
    `Transcript: ${input.transcript}`,
    `Meaning: ${input.summary}`,
    input.tags.length ? `Tags: ${input.tags.join(", ")}` : "",
    input.emotions.length ? `Emotions: ${input.emotions.join(", ")}` : "",
    input.intents.length ? `Intents: ${input.intents.join(", ")}` : "",
    input.aliases.length ? `Search aliases: ${input.aliases.join("; ")}` : "",
    input.situations.length ? `Use when: ${input.situations.join("; ")}` : "",
    input.sourceName ? `Source: ${input.sourceName}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function semanticInputHash(input: {
  text: string;
  metadataModel: string;
  embeddingModel: string;
  dimensions: number;
}) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export function cosineSimilarity(left: number[], right: number[]) {
  if (left.length !== right.length || left.length === 0) {
    return 0;
  }

  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;

  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftMagnitude += left[index] ** 2;
    rightMagnitude += right[index] ** 2;
  }

  const denominator = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);

  return denominator === 0 ? 0 : dot / denominator;
}

export function lexicalSearchBonus(query: string, values: string[]) {
  const normalizedQuery = normalizeSearch(query);

  if (!normalizedQuery) {
    return 0;
  }

  const normalizedValues = values.map(normalizeSearch);

  if (normalizedValues.some((value) => value === normalizedQuery)) {
    return 0.25;
  }

  return normalizedValues.some((value) => value.includes(normalizedQuery))
    ? 0.12
    : 0;
}
