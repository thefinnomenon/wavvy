import { config as loadDotenv } from "dotenv";
import { Prisma } from "@prisma/client";

loadDotenv({ path: ".env", override: false });
loadDotenv({ path: ".env.local", override: true });
process.env.WAVVY_WORKER = "1";

type RankedWavv = {
  title: string;
  slug: string;
  summary: string;
  semanticScore: number;
};

async function main() {
  const query = process.argv.slice(2).join(" ").trim();

  if (!query) {
    throw new Error(
      'Provide a search query, for example: npm run probe:semantic-search -- "suspicious question"',
    );
  }

  const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY or AI_API_KEY is required.");
  }

  const { createEmbedding } = await import("@/lib/ai/semantic-index");
  const { requirePrisma } = await import("@/lib/db/prisma");
  const prisma = requirePrisma();
  const indexConfig = await prisma.wavvSemanticIndex.findFirst({
    select: {
      embeddingModel: true,
      embeddingDimensions: true,
    },
  });

  if (!indexConfig) {
    throw new Error("No semantic index records exist yet.");
  }

  const queryEmbedding = await createEmbedding({
    apiKey,
    text: query,
    model: indexConfig.embeddingModel,
    dimensions: indexConfig.embeddingDimensions,
  });
  const vector = `[${queryEmbedding.embedding.join(",")}]`;
  const ranked = await prisma.$queryRaw<RankedWavv[]>(Prisma.sql`
    SELECT
      w."title",
      w."slug",
      semantic."summary",
      1 - (semantic."embedding" <=> ${vector}::vector) AS "semanticScore"
    FROM "WavvSemanticIndex" semantic
    JOIN "Wavv" w ON w."id" = semantic."wavvId"
    ORDER BY semantic."embedding" <=> ${vector}::vector
    LIMIT 5
  `);

  console.log(
    JSON.stringify(
      {
        query,
        model: indexConfig.embeddingModel,
        dimensions: indexConfig.embeddingDimensions,
        results: ranked.map((result) => ({
          ...result,
          semanticScore: round(result.semanticScore),
        })),
      },
      null,
      2,
    ),
  );
  await prisma.$disconnect();
}

function round(value: number) {
  return Math.round(value * 10_000) / 10_000;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
