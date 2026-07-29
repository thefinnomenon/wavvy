-- CreateTable
CREATE TABLE "WavvSemanticIndex" (
    "id" TEXT NOT NULL,
    "wavvId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "emotions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "intents" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "embedding" JSONB NOT NULL,
    "embeddingModel" TEXT NOT NULL,
    "embeddingDimensions" INTEGER NOT NULL,
    "inputHash" TEXT NOT NULL,
    "metadataModel" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WavvSemanticIndex_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WavvSemanticIndex_wavvId_key" ON "WavvSemanticIndex"("wavvId");

-- CreateIndex
CREATE INDEX "WavvSemanticIndex_inputHash_idx" ON "WavvSemanticIndex"("inputHash");

-- AddForeignKey
ALTER TABLE "WavvSemanticIndex" ADD CONSTRAINT "WavvSemanticIndex_wavvId_fkey" FOREIGN KEY ("wavvId") REFERENCES "Wavv"("id") ON DELETE CASCADE ON UPDATE CASCADE;
