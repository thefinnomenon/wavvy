"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function SignOutButton() {
  const { href, t } = useI18n();
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setIsPending(true);
    setError(null);

    try {
      const result = await authClient.signOut();

      if (result.error) {
        setError(result.error.message ?? t("signout.failed"));
        return;
      }

      router.push(href("/"));
      router.refresh();
    } catch {
      setError(t("signout.failed"));
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={isPending}
        onClick={() => void signOut()}
      >
        {isPending ? t("signout.pending") : t("signout.button")}
      </Button>
      {error ? (
        <p className="text-sm font-semibold text-[#9f2f24]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
