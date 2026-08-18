import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { magicLink } from "better-auth/plugins";

import { prisma } from "@/lib/db/prisma";
import {
  getAppUrl,
  serverEnv,
  usesDevelopmentMagicLinkFallback,
} from "@/lib/env/server";
import { portuguesePathPrefix, type Locale } from "@/lib/i18n/config";
import { translate } from "@/lib/i18n/dictionaries";
import { rememberDevelopmentMagicLink } from "@/server/services/development-magic-link";

async function sendMagicLink({
  email,
  url,
  metadata,
}: {
  email: string;
  url: string;
  metadata?: Record<string, unknown>;
}) {
  if (usesDevelopmentMagicLinkFallback()) {
    rememberDevelopmentMagicLink({
      requestId:
        typeof metadata?.developmentRequestId === "string"
          ? metadata.developmentRequestId
          : undefined,
      url,
    });
    console.info(`[wavvy:auth] Magic link for ${email}: ${url}`);
    return;
  }

  if (!serverEnv.RESEND_API_KEY || !serverEnv.EMAIL_FROM) {
    throw new Error(
      "RESEND_API_KEY and EMAIL_FROM are required to send magic links.",
    );
  }

  const locale = magicLinkLocale(url);
  const subject = translate(locale, "signin.emailSubject");
  const instruction = translate(locale, "signin.emailInstruction");
  const expiry = translate(locale, "signin.emailExpiry");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${serverEnv.RESEND_API_KEY}`,
      "content-type": "application/json",
      "user-agent": "Wavvy/1.0",
    },
    body: JSON.stringify({
      from: serverEnv.EMAIL_FROM,
      to: [email],
      subject,
      text: translate(locale, "signin.emailText", { url }),
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#2f2c28;line-height:1.6"><h1 style="font-size:24px">${subject}</h1><p>${instruction}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;border-radius:999px;background:#ec4b36;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">${subject}</a></p><p style="color:#635c54;font-size:14px">${expiry}</p></div>`,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Resend rejected the magic-link email (${response.status}).`,
    );
  }
}

function magicLinkLocale(value: string): Locale {
  try {
    const callbackURL = new URL(value).searchParams.get("callbackURL") ?? "";
    return callbackURL === portuguesePathPrefix ||
      callbackURL.startsWith(`${portuguesePathPrefix}/`)
      ? "pt-BR"
      : "en";
  } catch {
    return "en";
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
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
