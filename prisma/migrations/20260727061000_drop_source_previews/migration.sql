ALTER TABLE "Submission" DROP CONSTRAINT IF EXISTS "Submission_sourcePreviewId_fkey";

DROP INDEX IF EXISTS "Submission_sourcePreviewId_idx";

ALTER TABLE "Submission" DROP COLUMN IF EXISTS "sourcePreviewId";

DROP TABLE IF EXISTS "SourcePreview";

DROP TYPE IF EXISTS "SourcePreviewStatus";
