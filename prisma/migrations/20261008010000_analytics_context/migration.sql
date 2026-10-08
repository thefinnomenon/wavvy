ALTER TABLE "AnalyticsEvent" ADD COLUMN "visitorId" TEXT, ADD COLUMN "sessionId" TEXT, ADD COLUMN "flowId" TEXT, ADD COLUMN "path" TEXT, ADD COLUMN "submissionId" TEXT;
CREATE INDEX "AnalyticsEvent_sessionId_createdAt_idx" ON "AnalyticsEvent"("sessionId", "createdAt");
CREATE INDEX "AnalyticsEvent_visitorId_createdAt_idx" ON "AnalyticsEvent"("visitorId", "createdAt");
CREATE INDEX "AnalyticsEvent_flowId_createdAt_idx" ON "AnalyticsEvent"("flowId", "createdAt");
CREATE INDEX "AnalyticsEvent_submissionId_idx" ON "AnalyticsEvent"("submissionId");
CREATE INDEX "AnalyticsEvent_createdAt_idx" ON "AnalyticsEvent"("createdAt");
