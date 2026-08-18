import { NextResponse, type NextRequest } from "next/server";

import {
  defaultLocale,
  isLocale,
  localeCookieName,
  localeFromLanguageHeader,
  localeRequestHeader,
  portuguesePathPrefix,
  type Locale,
} from "@/lib/i18n/config";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const explicitLocale = localeFromQuery(url.searchParams.get("lang"));

  if (url.searchParams.has("lang")) {
    url.searchParams.delete("lang");
    const destination = withLocalePath(url, explicitLocale ?? defaultLocale);
    const response = NextResponse.redirect(destination);
    setLocaleCookie(response, explicitLocale ?? defaultLocale);
    return response;
  }

  const hasPortuguesePrefix =
    url.pathname === portuguesePathPrefix ||
    url.pathname.startsWith(`${portuguesePathPrefix}/`);

  if (hasPortuguesePrefix) {
    url.pathname = url.pathname.slice(portuguesePathPrefix.length) || "/";
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(localeRequestHeader, "pt-BR");
    const response = NextResponse.rewrite(url, {
      request: { headers: requestHeaders },
    });
    setLocaleCookie(response, "pt-BR");
    return response;
  }

  const savedLocale = request.cookies.get(localeCookieName)?.value;
  const locale = isLocale(savedLocale)
    ? savedLocale
    : localeFromLanguageHeader(request.headers.get("accept-language"));

  if (locale === "pt-BR") {
    return NextResponse.redirect(withLocalePath(url, locale));
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(localeRequestHeader, defaultLocale);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    "/((?!api|admin|media|_next|icons|icon\\.svg|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|.*\\.[^/]+$).*)",
  ],
};

function localeFromQuery(value: string | null): Locale | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  if (normalized === "pt" || normalized === "pt-br") return "pt-BR";
  if (normalized === "en" || normalized === "en-us") return "en";
  return null;
}

function withLocalePath(url: URL, locale: Locale) {
  const currentPath = url.pathname;
  const withoutPortuguesePrefix =
    currentPath === portuguesePathPrefix
      ? "/"
      : currentPath.startsWith(`${portuguesePathPrefix}/`)
        ? currentPath.slice(portuguesePathPrefix.length)
        : currentPath;
  url.pathname =
    locale === "pt-BR"
      ? withoutPortuguesePrefix === "/"
        ? portuguesePathPrefix
        : `${portuguesePathPrefix}${withoutPortuguesePrefix}`
      : withoutPortuguesePrefix;
  return url;
}

function setLocaleCookie(response: NextResponse, locale: Locale) {
  response.cookies.set(localeCookieName, locale, {
    httpOnly: true,
    maxAge: ONE_YEAR_SECONDS,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
}
