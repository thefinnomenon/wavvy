import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { magicLink } from "better-auth/plugins";

import { prisma } from "@/lib/db/prisma";
import { getAppUrl, serverEnv } from "@/lib/env/server";

async function sendMagicLink({ email, url }: { email: string; url: string }) {
  if (!serverEnv.RESEND_API_KEY || !serverEnv.EMAIL_FROM) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "RESEND_API_KEY and EMAIL_FROM are required to send production magic links.",
      );
    }

    console.info(`[wavvy:auth] Magic link for ${email}: ${url}`);
    return;
  }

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
      subject: "Sign in to Wavvy",
      text: `Use this link to sign in to Wavvy:\n\n${url}\n\nThis link expires shortly and can only be used once.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#2f2c28;line-height:1.6"><h1 style="font-size:24px">Sign in to Wavvy</h1><p>Use the button below to finish signing in.</p><p><a href="${escapeHtml(url)}" style="display:inline-block;border-radius:999px;background:#ec4b36;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">Sign in to Wavvy</a></p><p style="color:#635c54;font-size:14px">This link expires shortly and can only be used once.</p></div>`,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Resend rejected the magic-link email (${response.status}).`,
    );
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
