"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function SignOutButton() {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setIsPending(true);
    setError(null);

    try {
      const result = await authClient.signOut();

      if (result.error) {
        setError(result.error.message ?? "Sign out could not be completed.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Sign out could not be completed.");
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
        {isPending ? "Signing out..." : "Sign out"}
      </Button>
      {error ? (
        <p className="text-sm font-semibold text-[#9f2f24]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
