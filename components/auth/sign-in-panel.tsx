"use client";

import { type FormEvent, useState } from "react";
import { createAuthClient } from "better-auth/react";
import { magicLinkClient } from "better-auth/client/plugins";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const authClient = createAuthClient({
  plugins: [magicLinkClient()],
});

type SignInPanelProps = {
  googleEnabled: boolean;
};

export function SignInPanel({ googleEnabled }: SignInPanelProps) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    setStatus("Sending magic link...");
    setPendingAction("magic");

    try {
      const result = await authClient.signIn.magicLink({
        email: normalizedEmail,
        callbackURL: "/account",
      });

      if (result.error) {
        setError(result.error.message ?? "Magic link sign-in could not start.");
        setStatus(null);
        return;
      }

      setStatus("Check your email for a sign-in link.");
    } catch {
      setError("Magic link sign-in could not start.");
      setStatus(null);
    } finally {
      setPendingAction(null);
    }
  }

  async function signInWithGoogle() {
    if (!googleEnabled) {
      setError("Google sign-in is not configured for this environment.");
      return;
    }

    setError(null);
    setStatus("Opening Google sign-in...");
    setPendingAction("google");

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: "/account",
      });

      if (result.error) {
        setError(result.error.message ?? "Google sign-in could not start.");
        setStatus(null);
      }
    } catch {
      setError("Google sign-in could not start.");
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
              ? "Opening Google..."
              : "Continue with Google"}
          </Button>
          <div className="flex items-center gap-3 text-xs font-bold tracking-[0.08em] text-[#8d8377] uppercase">
            <span className="h-px flex-1 bg-[#e2dbd0]" />
            Or
            <span className="h-px flex-1 bg-[#e2dbd0]" />
          </div>
        </>
      ) : null}

      <form
        className="grid gap-2"
        onSubmit={(event) => void signInWithMagicLink(event)}
      >
        <Input
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError(null);
            setStatus(null);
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
          {pendingAction === "magic" ? "Sending..." : "Send magic link"}
        </Button>
      </form>
      {status ? (
        <p className="text-sm font-semibold text-[#635c54]" role="status">
          {status}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm font-semibold text-[#9f2f24]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
