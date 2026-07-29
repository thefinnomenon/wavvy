CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "WavvSemanticIndex"
ALTER COLUMN "embedding" TYPE vector(512)
USING "embedding"::text::vector;

CREATE INDEX "WavvSemanticIndex_embedding_hnsw_idx"
ON "WavvSemanticIndex"
USING hnsw ("embedding" vector_cosine_ops);
