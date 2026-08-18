export const supportedLocales = ["en", "pt-BR"] as const;

export type Locale = (typeof supportedLocales)[number];

export const defaultLocale: Locale = "en";
export const localeCookieName = "wavvy-locale";
export const localeRequestHeader = "x-wavvy-locale";
export const portuguesePathPrefix = "/pt-br";

export function isLocale(value: unknown): value is Locale {
  return supportedLocales.includes(value as Locale);
}

export function localeFromLanguageHeader(value: string | null): Locale {
  if (!value) return defaultLocale;

  const languages = value
    .split(",")
    .map((part) => part.trim().split(";")[0]?.toLowerCase())
    .filter(Boolean);

  return languages.some(
    (language) => language === "pt" || language?.startsWith("pt-"),
  )
    ? "pt-BR"
    : defaultLocale;
}

export function localePath(path: string, locale: Locale) {
  if (!path.startsWith("/") || path.startsWith("//")) return path;

  const [pathname, suffix = ""] = splitPathSuffix(path);
  const withoutPortuguesePrefix =
    pathname === portuguesePathPrefix
      ? "/"
      : pathname.startsWith(`${portuguesePathPrefix}/`)
        ? pathname.slice(portuguesePathPrefix.length)
        : pathname;

  if (locale === "pt-BR") {
    const localized =
      withoutPortuguesePrefix === "/"
        ? portuguesePathPrefix
        : `${portuguesePathPrefix}${withoutPortuguesePrefix}`;
    return `${localized}${suffix}`;
  }

  return `${withoutPortuguesePrefix}${suffix}`;
}

function splitPathSuffix(path: string): [string, string] {
  const suffixIndex = path.search(/[?#]/);
  return suffixIndex === -1
    ? [path, ""]
    : [path.slice(0, suffixIndex), path.slice(suffixIndex)];
}
