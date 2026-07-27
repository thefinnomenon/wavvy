import type { MediaSourceAdapter } from "@/lib/media/source-adapters";
import { unsupportedProviderInspection } from "@/lib/media/source-adapters";

export const youtubeAdapter: MediaSourceAdapter = {
  canHandle(url) {
    return (
      url.hostname.includes("youtube.com") || url.hostname.includes("youtu.be")
    );
  },
  async inspect(url) {
    return unsupportedProviderInspection(url.href);
  },
  async import(url) {
    throw new Error(`YouTube import is not implemented for ${url.href}.`);
  },
};
