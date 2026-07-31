"use client";

import { Plus, UserRound } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { signInHref } from "@/lib/auth/redirect";

export function HeaderActions() {
  const { data: session } = authClient.useSession();
  const user = session?.user;
  const accountHref = user ? "/account" : signInHref("/account");
  const createHref = user ? "/create" : signInHref("/create");
  const initial = (user?.name || user?.email || "")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <nav aria-label="Account and creation" className="flex items-center gap-2">
      <Button asChild size="sm">
        <Link href={createHref}>
          <Plus aria-hidden="true" size={17} />
          Create
        </Link>
      </Button>
      <Link
        href={accountHref}
        aria-label={user ? "Open your account" : "Sign in"}
        title={user ? "Account" : "Sign in"}
        className="border-border bg-card text-card-foreground hover:bg-muted focus-visible:ring-ring flex h-10 w-10 items-center justify-center rounded-full border text-sm font-black transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        {initial || <UserRound aria-hidden="true" size={18} />}
      </Link>
    </nav>
  );
}
