import { z } from "zod";

import {
  allowsRemoteMediaStorage,
  assertNonProductionDatabaseIsLocal,
} from "@/lib/env/runtime-isolation";

const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());
const optionalSecret = z.preprocess(
  emptyToUndefined,
  z.string().min(16).optional(),
);

const serverEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: optionalUrl,
  DATABASE_URL: optionalUrl,
  BETTER_AUTH_SECRET: optionalSecret,
  BETTER_AUTH_URL: optionalUrl,
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  ADMIN_PASSWORD: optionalString,
  EMAIL_FROM: optionalString,
  RESEND_API_KEY: optionalString,
  R2_ACCOUNT_ID: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalString,
  R2_BUCKET_NAME: optionalString,
  R2_PUBLIC_BASE_URL: optionalUrl,
  R2_ENDPOINT: optionalUrl,
  CLOUD_RUN_PROCESSING_ENABLED: optionalString,
  CLOUD_RUN_PROCESSING_PROJECT_ID: optionalString,
  CLOUD_RUN_PROCESSING_REGION: optionalString,
  CLOUD_RUN_PROCESSING_JOB_NAME: optionalString,
  CLOUD_RUN_PROCESSING_SERVICE_URL: optionalUrl,
  CLOUD_RUN_PROCESSING_QUEUE_NAME: optionalString,
  CLOUD_RUN_PROCESSING_INVOKER_SERVICE_ACCOUNT: optionalString,
  CLOUD_RUN_PROCESSING_TASK_TIMEOUT: optionalString,
  GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON: optionalString,
  AI_PROVIDER: optionalString,
  AI_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  AI_MODEL: optionalString,
  TRANSCRIPTION_MODEL: optionalString,
  EMBEDDING_MODEL: optionalString,
  VOICE_GENERATION_ENABLED: optionalString,
  FISH_API_KEY: optionalString,
  FISH_AUDIO_MODEL: optionalString,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export const serverEnv = serverEnvSchema.parse(process.env);

assertNonProductionDatabaseIsLocal({
  databaseUrl: serverEnv.DATABASE_URL,
  nodeEnv: process.env.NODE_ENV,
});

export function getAppUrl() {
  return (
    serverEnv.NEXT_PUBLIC_APP_URL ??
    serverEnv.BETTER_AUTH_URL ??
    "http://localhost:3000"
  );
}

export function isDatabaseConfigured() {
  return Boolean(serverEnv.DATABASE_URL);
}

export function isR2Configured() {
  return Boolean(
    allowsRemoteMediaStorage() &&
    serverEnv.R2_ACCESS_KEY_ID &&
    serverEnv.R2_SECRET_ACCESS_KEY &&
    serverEnv.R2_BUCKET_NAME &&
    getR2Endpoint(),
  );
}

export function isGoogleAuthConfigured() {
  return Boolean(serverEnv.GOOGLE_CLIENT_ID && serverEnv.GOOGLE_CLIENT_SECRET);
}

export function isMagicLinkConfigured() {
  return (
    process.env.NODE_ENV !== "production" ||
    Boolean(serverEnv.RESEND_API_KEY && serverEnv.EMAIL_FROM)
  );
}

export function usesDevelopmentMagicLinkFallback() {
  return (
    process.env.NODE_ENV !== "production" &&
    (!serverEnv.RESEND_API_KEY || !serverEnv.EMAIL_FROM)
  );
}

export function isVoiceGenerationEnabled() {
  return serverEnv.VOICE_GENERATION_ENABLED === "true";
}

export function getR2Endpoint() {
  if (serverEnv.R2_ACCOUNT_ID) {
    return `https://${serverEnv.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  }

  return serverEnv.R2_ENDPOINT;
}
