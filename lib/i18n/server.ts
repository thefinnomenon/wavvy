import { headers } from "next/headers";

import {
  defaultLocale,
  isLocale,
  localeRequestHeader,
  type Locale,
} from "@/lib/i18n/config";
import {
  translate,
  type TranslationKey,
  type TranslationValues,
} from "@/lib/i18n/dictionaries";

export async function getRequestLocale(): Promise<Locale> {
  const value = (await headers()).get(localeRequestHeader);
  return isLocale(value) ? value : defaultLocale;
}

export async function getServerTranslator() {
  const locale = await getRequestLocale();
  return {
    locale,
    t: (key: TranslationKey, values?: TranslationValues) =>
      translate(locale, key, values),
  };
}
