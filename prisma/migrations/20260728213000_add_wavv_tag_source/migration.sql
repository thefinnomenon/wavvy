-- Existing tag provenance cannot be reconstructed safely, so preserve all
-- current associations as visible imported tags.
ALTER TABLE "WavvTag"
ADD COLUMN "source" "AliasSource" NOT NULL DEFAULT 'IMPORTED';

ALTER TABLE "WavvTag"
DROP CONSTRAINT "WavvTag_pkey";

ALTER TABLE "WavvTag"
ADD CONSTRAINT "WavvTag_pkey"
PRIMARY KEY ("wavvId", "tagId", "source");

CREATE INDEX "WavvTag_wavvId_source_idx"
ON "WavvTag"("wavvId", "source");
