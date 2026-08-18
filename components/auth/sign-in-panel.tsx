"use client";

import { type FormEvent, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";
import { signInHref } from "@/lib/auth/redirect";

type SignInPanelProps = {
  googleEnabled: boolean;
  magicLinkEnabled: boolean;
  developmentMagicLinkEnabled: boolean;
  callbackURL: string;
};

export function SignInPanel({
  googleEnabled,
  magicLinkEnabled,
  developmentMagicLinkEnabled,
  callbackURL,
}: SignInPanelProps) {
  const { href, t } = useI18n();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [developmentMagicLink, setDevelopmentMagicLink] = useState<
    string | null
  >(null);
  const [pendingAction, setPendingAction] = useState<"google" | "magic" | null>(
    null,
  );

  async function signInWithMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      return;
    }

    setError(null);
    setStatus(
      developmentMagicLinkEnabled
        ? t("signin.creatingLocal")
        : t("signin.sendingLink"),
    );
    setDevelopmentMagicLink(null);
    setPendingAction("magic");

    try {
      const developmentRequestId = developmentMagicLinkEnabled
        ? crypto.randomUUID()
        : undefined;
      const result = await authClient.signIn.magicLink({
        email: normalizedEmail,
        callbackURL,
        newUserCallbackURL: callbackURL,
        errorCallbackURL: href(signInHref(callbackURL)),
        metadata: developmentRequestId ? { developmentRequestId } : undefined,
      });

      if (result.error) {
        setError(result.error.message ?? t("signin.magicFailed"));
        setStatus(null);
        return;
      }

      if (developmentRequestId) {
        const response = await fetch(
          `/api/auth/dev-magic-link?requestId=${encodeURIComponent(developmentRequestId)}`,
          { cache: "no-store" },
        );
        const payload = (await response.json().catch(() => null)) as {
          url?: unknown;
        } | null;
        const localMagicLink = developmentMagicLinkUrl(payload?.url);

        if (!response.ok || !localMagicLink) {
          setError(t("signin.localFailed"));
          setStatus(null);
          return;
        }

        setDevelopmentMagicLink(localMagicLink);
        setStatus(t("signin.openLocal"));
      } else {
        setStatus(t("signin.checkEmail"));
      }
    } catch {
      setError(t("signin.magicFailed"));
      setStatus(null);
    } finally {
      setPendingAction(null);
    }
  }

  async function signInWithGoogle() {
    if (!googleEnabled) {
      setError(t("signin.googleUnconfigured"));
      return;
    }

    setError(null);
    setStatus(t("signin.openingGoogle"));
    setPendingAction("google");

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL,
        newUserCallbackURL: callbackURL,
        errorCallbackURL: href(signInHref(callbackURL)),
      });

      if (result.error) {
        setError(result.error.message ?? t("signin.googleFailed"));
        setStatus(null);
      }
    } catch {
      setError(t("signin.googleFailed"));
      setStatus(null);
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="grid gap-4 rounded-[8px] border border-[#e2dbd0] bg-white p-4 shadow-sm">
      {googleEnabled ? (
        <>
          <Button
            type="button"
            className="w-full"
            disabled={pendingAction !== null}
            onClick={() => void signInWithGoogle()}
          >
            {pendingAction === "google"
              ? t("signin.openingGoogle")
              : t("signin.continueGoogle")}
          </Button>
          {magicLinkEnabled ? (
            <div className="flex items-center gap-3 text-xs font-bold tracking-[0.08em] text-[#8d8377] uppercase">
              <span className="h-px flex-1 bg-[#e2dbd0]" />
              {t("signin.or")}
              <span className="h-px flex-1 bg-[#e2dbd0]" />
            </div>
          ) : null}
        </>
      ) : null}

      {magicLinkEnabled ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => void signInWithMagicLink(event)}
        >
          <label
            htmlFor="sign-in-email"
            className="text-sm font-bold text-[#2f2c28]"
          >
            {t("signin.email")}
          </label>
          <Input
            id="sign-in-email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
              setStatus(null);
              setDevelopmentMagicLink(null);
            }}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
          <Button
            type="submit"
            variant="secondary"
            className="w-full"
            disabled={!email.trim() || pendingAction !== null}
          >
            {pendingAction === "magic"
              ? developmentMagicLinkEnabled
                ? t("signin.creating")
                : t("signin.sending")
              : developmentMagicLinkEnabled
                ? t("signin.createLocal")
                : t("signin.emailLink")}
          </Button>
        </form>
      ) : null}
      {!googleEnabled && !magicLinkEnabled ? (
        <p className="text-sm font-semibold text-[#9f2f24]" role="alert">
          {t("signin.providersMissing")}
        </p>
      ) : null}
      {status ? (
        <p className="text-sm font-semibold text-[#635c54]" role="status">
          {status}
        </p>
      ) : null}
      {developmentMagicLink ? (
        <Button asChild className="w-full">
          <a href={developmentMagicLink}>{t("signin.continueLocal")}</a>
        </Button>
      ) : null}
      {error ? (
        <p className="text-sm font-semibold text-[#9f2f24]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function developmentMagicLinkUrl(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const url = new URL(value);
    return url.origin === window.location.origin &&
      url.pathname === "/api/auth/magic-link/verify"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
