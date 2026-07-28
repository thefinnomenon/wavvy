const trackingParamPrefixes = ["utm_"];
const trackingParams = new Set([
  "si",
  "feature",
  "fbclid",
  "gclid",
  "igsh",
  "mc_cid",
  "mc_eid",
]);

export function canonicalSourceUrl(input: string) {
  const url = new URL(input);
  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");

  normalizeYoutubeUrl(url);

  for (const key of [...url.searchParams.keys()]) {
    if (
      trackingParams.has(key.toLowerCase()) ||
      trackingParamPrefixes.some((prefix) =>
        key.toLowerCase().startsWith(prefix),
      )
    ) {
      url.searchParams.delete(key);
    }
  }

  url.searchParams.sort();

  return url.toString();
}

function normalizeYoutubeUrl(url: URL) {
  if (url.hostname === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean).at(0);

    if (id) {
      url.hostname = "youtube.com";
      url.pathname = `/watch`;
      url.searchParams.set("v", id);
    }
  }

  if (!url.hostname.endsWith("youtube.com")) {
    return;
  }

  const parts = url.pathname.split("/").filter(Boolean);

  if ((parts[0] === "shorts" || parts[0] === "embed") && parts[1]) {
    url.pathname = "/watch";
    url.searchParams.set("v", parts[1]);
  }
}
