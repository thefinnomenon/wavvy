UPDATE "ProcessingJob"
SET
  "status" = 'CANCELED',
  "completedAt" = NOW(),
  "output" = jsonb_build_object(
    'skipped',
    true,
    'reason',
    'Legacy stage jobs were replaced by one PROCESS_SUBMISSION job per submission.'
  )
WHERE
  "status" = 'QUEUED'
  AND "type" <> 'PROCESS_SUBMISSION'::"ProcessingJobType";
