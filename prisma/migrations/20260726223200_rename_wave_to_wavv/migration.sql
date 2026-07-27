-- Rename the core product model from Wave to Wavv while preserving existing rows.

ALTER TYPE "WaveStatus" RENAME TO "WavvStatus";

ALTER TABLE "Wave" RENAME TO "Wavv";
ALTER TABLE "WaveTag" RENAME TO "WavvTag";
ALTER TABLE "WaveSituation" RENAME TO "WavvSituation";

ALTER TABLE "WavvTag" RENAME COLUMN "waveId" TO "wavvId";
ALTER TABLE "SearchAlias" RENAME COLUMN "waveId" TO "wavvId";
ALTER TABLE "WavvSituation" RENAME COLUMN "waveId" TO "wavvId";
ALTER TABLE "ProcessingJob" RENAME COLUMN "waveId" TO "wavvId";
ALTER TABLE "ImportCandidate" RENAME COLUMN "approvedWaveId" TO "approvedWavvId";
ALTER TABLE "DuplicateCandidate" RENAME COLUMN "sourceWaveId" TO "sourceWavvId";
ALTER TABLE "DuplicateCandidate" RENAME COLUMN "possibleDuplicateWaveId" TO "possibleDuplicateWavvId";
ALTER TABLE "AnalyticsEvent" RENAME COLUMN "waveId" TO "wavvId";

ALTER TABLE "Wavv" RENAME CONSTRAINT "Wave_pkey" TO "Wavv_pkey";
ALTER TABLE "Wavv" RENAME CONSTRAINT "Wave_categoryId_fkey" TO "Wavv_categoryId_fkey";
ALTER TABLE "Wavv" RENAME CONSTRAINT "Wave_uploaderId_fkey" TO "Wavv_uploaderId_fkey";
ALTER TABLE "Wavv" RENAME CONSTRAINT "Wave_originalSubmissionId_fkey" TO "Wavv_originalSubmissionId_fkey";

ALTER TABLE "WavvTag" RENAME CONSTRAINT "WaveTag_pkey" TO "WavvTag_pkey";
ALTER TABLE "WavvTag" RENAME CONSTRAINT "WaveTag_waveId_fkey" TO "WavvTag_wavvId_fkey";
ALTER TABLE "WavvTag" RENAME CONSTRAINT "WaveTag_tagId_fkey" TO "WavvTag_tagId_fkey";

ALTER TABLE "WavvSituation" RENAME CONSTRAINT "WaveSituation_pkey" TO "WavvSituation_pkey";
ALTER TABLE "WavvSituation" RENAME CONSTRAINT "WaveSituation_waveId_fkey" TO "WavvSituation_wavvId_fkey";

ALTER TABLE "SearchAlias" RENAME CONSTRAINT "SearchAlias_waveId_fkey" TO "SearchAlias_wavvId_fkey";
ALTER TABLE "ProcessingJob" RENAME CONSTRAINT "ProcessingJob_waveId_fkey" TO "ProcessingJob_wavvId_fkey";
ALTER TABLE "ImportCandidate" RENAME CONSTRAINT "ImportCandidate_approvedWaveId_fkey" TO "ImportCandidate_approvedWavvId_fkey";
ALTER TABLE "DuplicateCandidate" RENAME CONSTRAINT "DuplicateCandidate_sourceWaveId_fkey" TO "DuplicateCandidate_sourceWavvId_fkey";
ALTER TABLE "DuplicateCandidate" RENAME CONSTRAINT "DuplicateCandidate_possibleDuplicateWaveId_fkey" TO "DuplicateCandidate_possibleDuplicateWavvId_fkey";
ALTER TABLE "AnalyticsEvent" RENAME CONSTRAINT "AnalyticsEvent_waveId_fkey" TO "AnalyticsEvent_wavvId_fkey";

ALTER INDEX "Wave_slug_key" RENAME TO "Wavv_slug_key";
ALTER INDEX "Wave_originalSubmissionId_key" RENAME TO "Wavv_originalSubmissionId_key";
ALTER INDEX "Wave_categoryId_idx" RENAME TO "Wavv_categoryId_idx";
ALTER INDEX "Wave_status_publishedAt_idx" RENAME TO "Wavv_status_publishedAt_idx";
ALTER INDEX "Wave_isFeatured_publishedAt_idx" RENAME TO "Wavv_isFeatured_publishedAt_idx";
ALTER INDEX "Wave_isTrending_publishedAt_idx" RENAME TO "Wavv_isTrending_publishedAt_idx";
ALTER INDEX "Wave_contentHash_idx" RENAME TO "Wavv_contentHash_idx";
ALTER INDEX "Wave_sourceUrl_idx" RENAME TO "Wavv_sourceUrl_idx";
ALTER INDEX "SearchAlias_waveId_idx" RENAME TO "SearchAlias_wavvId_idx";
ALTER INDEX "WaveSituation_normalizedText_idx" RENAME TO "WavvSituation_normalizedText_idx";
ALTER INDEX "WaveSituation_waveId_idx" RENAME TO "WavvSituation_wavvId_idx";
ALTER INDEX "ProcessingJob_waveId_idx" RENAME TO "ProcessingJob_wavvId_idx";
ALTER INDEX "ImportCandidate_approvedWaveId_idx" RENAME TO "ImportCandidate_approvedWavvId_idx";
ALTER INDEX "DuplicateCandidate_sourceWaveId_possibleDuplicateWaveId_rea_key" RENAME TO "DuplicateCandidate_sourceWavvId_possibleDuplicateWavvId_rea_key";
ALTER INDEX "AnalyticsEvent_waveId_name_idx" RENAME TO "AnalyticsEvent_wavvId_name_idx";
