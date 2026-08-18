"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";

import { localePath, type Locale } from "@/lib/i18n/config";
import {
  translate,
  type TranslationKey,
  type TranslationValues,
} from "@/lib/i18n/dictionaries";

type LocaleContextValue = {
  locale: Locale;
  href: (path: string) => string;
  t: (key: TranslationKey, values?: TranslationValues) => string;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const href = useCallback(
    (path: string) => localePath(path, locale),
    [locale],
  );
  const t = useCallback(
    (key: TranslationKey, values?: TranslationValues) =>
      translate(locale, key, values),
    [locale],
  );
  const value = useMemo<LocaleContextValue>(
    () => ({ locale, href, t }),
    [href, locale, t],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useI18n() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("useI18n must be used inside LocaleProvider.");
  return context;
}
