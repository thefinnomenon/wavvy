import { unstable_cache } from "next/cache";

import { createEmbedding } from "@/lib/ai/semantic-index";
import { serverEnv } from "@/lib/env/server";

export const getCachedSemanticQueryEmbedding = unstable_cache(
  async (query: string, model: string, dimensions: number) => {
    const apiKey = serverEnv.OPENAI_API_KEY ?? serverEnv.AI_API_KEY;

    if (!apiKey) {
      throw new Error("OpenAI API key is not configured for semantic search.");
    }

    const result = await createEmbedding({
      apiKey,
      text: query,
      model,
      dimensions,
    });

    return result.embedding;
  },
  ["wavvy-semantic-query-embedding-v1"],
  { revalidate: 60 * 60 * 24 },
);
