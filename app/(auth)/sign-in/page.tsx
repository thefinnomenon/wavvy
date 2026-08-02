import { redirect } from "next/navigation";

import { SignInPanel } from "@/components/auth/sign-in-panel";
import { SiteHeader } from "@/components/layout/site-header";
import { safeCallbackURL } from "@/lib/auth/redirect";
import {
  isGoogleAuthConfigured,
  isMagicLinkConfigured,
  usesDevelopmentMagicLinkFallback,
} from "@/lib/env/server";
import { getCurrentUser } from "@/server/services/auth-session";

export const dynamic = "force-dynamic";

type SignInPageProps = {
  searchParams: Promise<{
    callbackURL?: string | string[];
    error?: string | string[];
  }>;
};

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  const callbackURL = safeCallbackURL(params.callbackURL);
  const user = await getCurrentUser();
  const googleEnabled = isGoogleAuthConfigured();
  const magicLinkEnabled = isMagicLinkConfigured();
  const developmentMagicLinkEnabled = usesDevelopmentMagicLinkFallback();

  if (user) {
    redirect(callbackURL);
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-[calc(100vh-84px)] w-full max-w-md content-center gap-6 px-4 py-10 sm:px-6">
        <header>
          <p className="text-sm font-black text-[#13ac87]">Welcome to Wavvy</p>
          <h1 className="mt-2 text-4xl font-black tracking-normal text-[#2f2c28]">
            Sign in to create.
          </h1>
          <p className="mt-3 leading-7 text-[#635c54]">
            {signInDescription({
              googleEnabled,
              magicLinkEnabled,
              developmentMagicLinkEnabled,
            })}
          </p>
        </header>
        {params.error ? (
          <p
            className="rounded-[8px] border border-[#e2dbd0] bg-white p-3 text-sm font-semibold text-[#9f2f24]"
            role="alert"
          >
            That sign-in link could not be completed. Please try again.
          </p>
        ) : null}
        <SignInPanel
          googleEnabled={googleEnabled}
          magicLinkEnabled={magicLinkEnabled}
          developmentMagicLinkEnabled={developmentMagicLinkEnabled}
          callbackURL={callbackURL}
        />
      </main>
    </>
  );
}

function signInDescription(input: {
  googleEnabled: boolean;
  magicLinkEnabled: boolean;
  developmentMagicLinkEnabled: boolean;
}) {
  if (input.developmentMagicLinkEnabled) {
    return input.googleEnabled
      ? "Continue with Google or use a local one-time sign-in link."
      : "Use a local one-time link to sign in during development.";
  }

  if (input.googleEnabled && input.magicLinkEnabled) {
    return "Continue with Google or use a one-time link sent to your email.";
  }

  if (input.googleEnabled) {
    return "Continue with your Google account.";
  }

  if (input.magicLinkEnabled) {
    return "Use a one-time link sent to your email.";
  }

  return "Sign-in is not configured for this environment yet.";
}
