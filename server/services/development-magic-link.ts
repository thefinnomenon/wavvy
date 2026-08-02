const DEVELOPMENT_MAGIC_LINK_TTL_MS = 5 * 60 * 1000;
const DEVELOPMENT_REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DevelopmentMagicLink = {
  url: string;
  expiresAt: number;
};

const globalForDevelopmentMagicLinks = globalThis as typeof globalThis & {
  wavvyDevelopmentMagicLinks?: Map<string, DevelopmentMagicLink>;
};

const developmentMagicLinks =
  globalForDevelopmentMagicLinks.wavvyDevelopmentMagicLinks ??
  new Map<string, DevelopmentMagicLink>();

if (process.env.NODE_ENV !== "production") {
  globalForDevelopmentMagicLinks.wavvyDevelopmentMagicLinks =
    developmentMagicLinks;
}

export function rememberDevelopmentMagicLink(input: {
  requestId?: string;
  url: string;
}) {
  if (
    process.env.NODE_ENV === "production" ||
    !input.requestId ||
    !DEVELOPMENT_REQUEST_ID_PATTERN.test(input.requestId)
  ) {
    return false;
  }

  pruneExpiredLinks();
  developmentMagicLinks.set(input.requestId, {
    url: input.url,
    expiresAt: Date.now() + DEVELOPMENT_MAGIC_LINK_TTL_MS,
  });
  return true;
}

export function takeDevelopmentMagicLink(requestId: string) {
  if (
    process.env.NODE_ENV === "production" ||
    !DEVELOPMENT_REQUEST_ID_PATTERN.test(requestId)
  ) {
    return null;
  }

  pruneExpiredLinks();
  const link = developmentMagicLinks.get(requestId);
  developmentMagicLinks.delete(requestId);
  return link?.url ?? null;
}

function pruneExpiredLinks() {
  const now = Date.now();

  for (const [requestId, link] of developmentMagicLinks) {
    if (link.expiresAt <= now) {
      developmentMagicLinks.delete(requestId);
    }
  }
}
