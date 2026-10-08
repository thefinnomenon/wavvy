"use client";

import { Plus, UserRound } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useI18n } from "@/components/i18n/locale-provider";
import { authClient } from "@/lib/auth/client";
import { signInHref } from "@/lib/auth/redirect";
import { track } from "@/lib/analytics/client";

export function HeaderActions() {
  const { href, t } = useI18n();
  const { data: session } = authClient.useSession();
  const user = session?.user;
  const accountPath = href("/account");
  const createPath = href("/create");
  const accountHref = user ? accountPath : href(signInHref(accountPath));
  const createHref = user ? createPath : href(signInHref(createPath));
  const initial = (user?.name || user?.email || "")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <nav
      aria-label={t("nav.accountAndCreation")}
      className="flex items-center gap-2"
    >
      <LanguageSwitcher />
      <Button asChild size="sm">
        <Link href={createHref} onClick={() => track("create_clicked")}>
          <Plus aria-hidden="true" size={17} />
          {t("nav.create")}
        </Link>
      </Button>
      <Link
        href={accountHref}
        aria-label={user ? t("nav.openAccount") : t("nav.signIn")}
        title={user ? t("nav.account") : t("nav.signIn")}
        className="border-border bg-card text-card-foreground hover:bg-muted focus-visible:ring-ring flex h-10 w-10 items-center justify-center rounded-full border text-sm font-black transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        {initial || <UserRound aria-hidden="true" size={18} />}
      </Link>
    </nav>
  );
}
