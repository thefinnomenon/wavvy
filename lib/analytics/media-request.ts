export type MediaRequestSource =
  | { source: "internal" }
  | { source: "unknown" }
  | { source: "external"; referrerHost: string };

export function classifyMediaReferrer(
  referrer: string | null,
  requestUrl: string,
  appUrl: string,
): MediaRequestSource {
  if (!referrer) return { source: "unknown" };
  try {
    const url = new URL(referrer);
    if (!["http:", "https:"].includes(url.protocol))
      return { source: "unknown" };
    const host = url.hostname.toLowerCase();
    const internalHosts = new Set([
      new URL(requestUrl).hostname.toLowerCase(),
      new URL(appUrl).hostname.toLowerCase(),
      "wavvy.cc",
      "www.wavvy.cc",
    ]);
    return internalHosts.has(host)
      ? { source: "internal" }
      : { source: "external", referrerHost: host };
  } catch {
    return { source: "unknown" };
  }
}
