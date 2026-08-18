import { redirect } from "next/navigation";

import { SignInPanel } from "@/components/auth/sign-in-panel";
import { SiteHeader } from "@/components/layout/site-header";
import { safeCallbackURL } from "@/lib/auth/redirect";
import { localePath } from "@/lib/i18n/config";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import { getServerTranslator } from "@/lib/i18n/server";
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
  const { locale, t } = await getServerTranslator();
  const params = await searchParams;
  const callbackURL = safeCallbackURL(
    params.callbackURL,
    localePath("/account", locale),
  );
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
          <p className="text-sm font-black text-[#13ac87]">
            {t("signin.eyebrow")}
          </p>
          <h1 className="mt-2 text-4xl font-black tracking-normal text-[#2f2c28]">
            {t("signin.title")}
          </h1>
          <p className="mt-3 leading-7 text-[#635c54]">
            {t(
              signInDescriptionKey({
                googleEnabled,
                magicLinkEnabled,
                developmentMagicLinkEnabled,
              }),
            )}
          </p>
        </header>
        {params.error ? (
          <p
            className="rounded-[8px] border border-[#e2dbd0] bg-white p-3 text-sm font-semibold text-[#9f2f24]"
            role="alert"
          >
            {t("signin.error")}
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

function signInDescriptionKey(input: {
  googleEnabled: boolean;
  magicLinkEnabled: boolean;
  developmentMagicLinkEnabled: boolean;
}): TranslationKey {
  if (input.developmentMagicLinkEnabled) {
    return input.googleEnabled ? "signin.devBoth" : "signin.devMagic";
  }

  if (input.googleEnabled && input.magicLinkEnabled) {
    return "signin.both";
  }

  if (input.googleEnabled) {
    return "signin.googleOnly";
  }

  if (input.magicLinkEnabled) {
    return "signin.magicOnly";
  }

  return "signin.unconfigured";
}
