"use client";

import { Languages } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";

import { useI18n } from "@/components/i18n/locale-provider";
import { localePath, type Locale } from "@/lib/i18n/config";

export function LanguageSwitcher() {
  const { locale, t } = useI18n();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const nextLocale: Locale = locale === "pt-BR" ? "en" : "pt-BR";
  const params = new URLSearchParams(searchParams.toString());
  params.set("lang", nextLocale);
  const href = `${localePath(pathname, nextLocale)}?${params.toString()}`;
  const label = nextLocale === "pt-BR" ? t("nav.portuguese") : t("nav.english");

  return (
    <a
      href={href}
      aria-label={`${t("nav.language")}: ${label}`}
      title={`${t("nav.language")}: ${label}`}
      className="border-border bg-card text-card-foreground hover:bg-muted focus-visible:ring-ring flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-black transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <Languages aria-hidden="true" size={16} />
      {nextLocale === "pt-BR" ? "PT" : "EN"}
    </a>
  );
}
