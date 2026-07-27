export type MediaProvider =
  | "direct-audio"
  | "direct-video"
  | "youtube"
  | "tiktok"
  | "instagram"
  | "facebook"
  | "twitter"
  | "generic-webpage"
  | "unsupported";

export type MediaSourceInspection = {
  provider: MediaProvider;
  supported: boolean;
  reason?: string;
  contentType?: string;
};

export type ImportedMedia = {
  originalUrl: string;
  objectKey?: string;
  contentType?: string;
};

export interface MediaSourceAdapter {
  canHandle(url: URL): boolean;
  inspect(url: URL): Promise<MediaSourceInspection>;
  import(url: URL): Promise<ImportedMedia>;
}

const directAudioExtensions = [".mp3", ".m4a", ".aac", ".wav"];
const directVideoExtensions = [".mp4", ".mov", ".webm"];

export function detectMediaProvider(input: string): MediaProvider {
  const url = new URL(input);
  const host = url.hostname.replace(/^www\./, "");
  const pathname = url.pathname.toLowerCase();

  if (directAudioExtensions.some((extension) => pathname.endsWith(extension))) {
    return "direct-audio";
  }

  if (directVideoExtensions.some((extension) => pathname.endsWith(extension))) {
    return "direct-video";
  }

  if (host.includes("youtube.com") || host.includes("youtu.be")) {
    return "youtube";
  }

  if (host.includes("tiktok.com")) {
    return "tiktok";
  }

  if (host.includes("instagram.com")) {
    return "instagram";
  }

  if (host.includes("facebook.com") || host.includes("fb.watch")) {
    return "facebook";
  }

  if (
    host.includes("twitter.com") ||
    host.includes("x.com") ||
    host.includes("t.co")
  ) {
    return "twitter";
  }

  if (url.protocol === "http:" || url.protocol === "https:") {
    return "generic-webpage";
  }

  return "unsupported";
}

export const directMediaAdapter: MediaSourceAdapter = {
  canHandle(url) {
    return ["direct-audio", "direct-video"].includes(
      detectMediaProvider(url.href),
    );
  },
  async inspect(url) {
    const provider = detectMediaProvider(url.href);

    return {
      provider,
      supported: provider === "direct-audio" || provider === "direct-video",
      reason:
        provider === "direct-audio" || provider === "direct-video"
          ? undefined
          : "Only direct media URLs are supported in the first implementation.",
    };
  },
  async import(url) {
    return {
      originalUrl: url.href,
    };
  },
};

export function unsupportedProviderInspection(
  input: string,
): MediaSourceInspection {
  return {
    provider: detectMediaProvider(input),
    supported: false,
    reason:
      "This provider is classified but not yet imported automatically. Keep the submission for manual review.",
  };
}
