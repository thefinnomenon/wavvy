import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { magicLink } from "better-auth/plugins";

import { prisma } from "@/lib/db/prisma";
import { getAppUrl, serverEnv } from "@/lib/env/server";

async function sendMagicLink({ email, url }: { email: string; url: string }) {
  if (!serverEnv.RESEND_API_KEY) {
    console.info(`[wavvy:auth] Magic link for ${email}: ${url}`);
    return;
  }

  console.info(
    "[wavvy:auth] RESEND_API_KEY is configured, but the provider adapter is intentionally deferred.",
  );
}

export const auth = betterAuth({
  baseURL: serverEnv.BETTER_AUTH_URL ?? getAppUrl(),
  secret:
    serverEnv.BETTER_AUTH_SECRET ??
    "development-only-secret-change-before-production",
  trustedOrigins: [getAppUrl()],
  database: prisma
    ? prismaAdapter(prisma, {
        provider: "postgresql",
      })
    : undefined,
  user: {
    modelName: "user",
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "USER",
        input: false,
      },
      displayName: {
        type: "string",
        required: false,
      },
    },
  },
  session: {
    modelName: "session",
  },
  account: {
    modelName: "account",
  },
  verification: {
    modelName: "verification",
  },
  socialProviders:
    serverEnv.GOOGLE_CLIENT_ID && serverEnv.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: serverEnv.GOOGLE_CLIENT_ID,
            clientSecret: serverEnv.GOOGLE_CLIENT_SECRET,
          },
        }
      : undefined,
  plugins: [
    magicLink({
      sendMagicLink,
    }),
  ],
});
