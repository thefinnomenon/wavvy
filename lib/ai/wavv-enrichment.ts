import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import {
  createEmbedding,
  generateSemanticMetadata,
  semanticInputHash,
  semanticSearchDocument,
  type SemanticMetadata,
} from "@/lib/ai/semantic-index";
import { normalizeSearch } from "@/lib/normalize-search";

export type SemanticEnrichment = {
  metadata: SemanticMetadata;
  metadataModel: string;
  embedding: number[];
  embeddingModel: string;
  embeddingDimensions: number;
  inputHash: string;
};

export async function generateSemanticEnrichment(input: {
  apiKey: string;
  title: string;
  transcript: string;
  currentTags: string[];
  sourceName?: string | null;
  metadataModel?: string;
  embeddingModel?: string;
}) {
  const generated = await generateSemanticMetadata({
    apiKey: input.apiKey,
    model: input.metadataModel,
    title: input.title,
    transcript: input.transcript,
    currentTags: input.currentTags,
    sourceName: input.sourceName,
  });
  const allTags = [
    ...new Set([...input.currentTags, ...generated.metadata.tags]),
  ];
  const document = semanticSearchDocument({
    title: input.title,
    transcript: input.transcript,
    summary: generated.metadata.summary,
    tags: allTags,
    emotions: generated.metadata.emotions,
    intents: generated.metadata.intents,
    aliases: generated.metadata.searchAliases,
    situations: generated.metadata.situations,
    sourceName: input.sourceName,
  });
  const embedded = await createEmbedding({
    apiKey: input.apiKey,
    text: document,
    model: input.embeddingModel,
  });

  return {
    metadata: generated.metadata,
    metadataModel: generated.model,
    embedding: embedded.embedding,
    embeddingModel: embedded.model,
    embeddingDimensions: embedded.dimensions,
    inputHash: semanticInputHash({
      text: document,
      metadataModel: generated.model,
      embeddingModel: embedded.model,
      dimensions: embedded.dimensions,
    }),
  } satisfies SemanticEnrichment;
}

export async function persistSemanticEnrichment(
  transaction: Prisma.TransactionClient,
  input: {
    wavvId: string;
    currentLanguage: string;
    enrichment: SemanticEnrichment;
  },
) {
  const { metadata } = input.enrichment;

  await transaction.searchAlias.deleteMany({
    where: { wavvId: input.wavvId, source: "AI" },
  });
  await transaction.wavvSituation.deleteMany({
    where: { wavvId: input.wavvId, source: "AI" },
  });

  if (metadata.searchAliases.length) {
    await transaction.searchAlias.createMany({
      data: metadata.searchAliases.map((phrase) => ({
        phrase,
        normalizedPhrase: normalizeSearch(phrase),
        source: "AI",
        wavvId: input.wavvId,
      })),
    });
  }

  if (metadata.situations.length) {
    await transaction.wavvSituation.createMany({
      data: metadata.situations.map((text) => ({
        text,
        normalizedText: normalizeSearch(text),
        source: "AI",
        wavvId: input.wavvId,
      })),
    });
  }

  for (const name of metadata.tags) {
    const normalizedName = normalizeSearch(name);
    const slug = normalizedName.replace(/\s+/g, "-");

    if (!slug) {
      continue;
    }

    const tag = await transaction.tag.upsert({
      where: { slug },
      update: {},
      create: {
        slug,
        name,
        normalizedName,
      },
    });

    await transaction.wavvTag.upsert({
      where: {
        wavvId_tagId_source: {
          wavvId: input.wavvId,
          tagId: tag.id,
          source: "AI",
        },
      },
      update: {},
      create: {
        wavvId: input.wavvId,
        tagId: tag.id,
        source: "AI",
      },
    });
  }

  if (input.currentLanguage === "und") {
    await transaction.wavv.update({
      where: { id: input.wavvId },
      data: { language: metadata.language },
    });
  }

  const embedding = `[${input.enrichment.embedding.join(",")}]`;

  await transaction.$executeRaw(Prisma.sql`
    INSERT INTO "WavvSemanticIndex" (
      "id",
      "wavvId",
      "summary",
      "emotions",
      "intents",
      "embedding",
      "embeddingModel",
      "embeddingDimensions",
      "inputHash",
      "metadataModel",
      "createdAt",
      "updatedAt"
    )
    VALUES (
      ${randomUUID()},
      ${input.wavvId},
      ${metadata.summary},
      ${metadata.emotions},
      ${metadata.intents},
      ${embedding}::vector,
      ${input.enrichment.embeddingModel},
      ${input.enrichment.embeddingDimensions},
      ${input.enrichment.inputHash},
      ${input.enrichment.metadataModel},
      NOW(),
      NOW()
    )
    ON CONFLICT ("wavvId") DO UPDATE SET
      "summary" = EXCLUDED."summary",
      "emotions" = EXCLUDED."emotions",
      "intents" = EXCLUDED."intents",
      "embedding" = EXCLUDED."embedding",
      "embeddingModel" = EXCLUDED."embeddingModel",
      "embeddingDimensions" = EXCLUDED."embeddingDimensions",
      "inputHash" = EXCLUDED."inputHash",
      "metadataModel" = EXCLUDED."metadataModel",
      "updatedAt" = NOW()
  `);
}

export async function clearSemanticEnrichment(
  transaction: Prisma.TransactionClient,
  wavvId: string,
) {
  await transaction.searchAlias.deleteMany({
    where: { wavvId, source: "AI" },
  });
  await transaction.wavvSituation.deleteMany({
    where: { wavvId, source: "AI" },
  });
  await transaction.wavvSemanticIndex.deleteMany({
    where: { wavvId },
  });
}
