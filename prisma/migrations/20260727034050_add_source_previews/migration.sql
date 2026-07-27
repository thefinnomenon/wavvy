-- CreateEnum
CREATE TYPE "SourcePreviewStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED', 'EXPIRED');

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "sourcePreviewId" TEXT;

-- CreateTable
CREATE TABLE "SourcePreview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "originalUrl" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" "SourcePreviewStatus" NOT NULL DEFAULT 'QUEUED',
    "objectKey" TEXT,
    "filename" TEXT,
    "title" TEXT,
    "contentType" TEXT,
    "sizeBytes" INTEGER,
    "durationSeconds" DOUBLE PRECISION,
    "metadata" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourcePreview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SourcePreview_userId_status_idx" ON "SourcePreview"("userId", "status");

-- CreateIndex
CREATE INDEX "SourcePreview_canonicalUrl_idx" ON "SourcePreview"("canonicalUrl");

-- CreateIndex
CREATE INDEX "SourcePreview_expiresAt_idx" ON "SourcePreview"("expiresAt");

-- CreateIndex
CREATE INDEX "Submission_sourcePreviewId_idx" ON "Submission"("sourcePreviewId");

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_sourcePreviewId_fkey" FOREIGN KEY ("sourcePreviewId") REFERENCES "SourcePreview"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourcePreview" ADD CONSTRAINT "SourcePreview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
