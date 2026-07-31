const MAX_CALLBACK_URL_LENGTH = 16_384;

export function safeCallbackURL(
  input: string | string[] | undefined,
  fallback = "/account",
) {
  const candidate = Array.isArray(input) ? input[0] : input;

  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.includes("\\") ||
    candidate.length > MAX_CALLBACK_URL_LENGTH
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, "http://wavvy.local");

    if (parsed.origin !== "http://wavvy.local") {
      return fallback;
    }

    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return fallback;
  }
}

export function signInHref(callbackURL: string) {
  const params = new URLSearchParams({ callbackURL });
  return `/sign-in?${params.toString()}`;
}
