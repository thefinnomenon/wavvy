import { existsSync } from "node:fs";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { describe, expect, it } from "vitest";

import type { MediaProvider } from "@/lib/media/source-adapters";
import { resolveRapidApiMedia } from "@/server/importers/rapidapi-media";

loadDotEnv();

const runLiveDownloads = process.env.WAVVY_RUN_LIVE_DOWNLOAD_TESTS === "1";
const liveProviders = ["youtube", "tiktok", "facebook", "instagram"] as const;
const liveUrls: Record<(typeof liveProviders)[number], string> = {
  youtube: process.env.WAVVY_LIVE_YOUTUBE_URL ?? "",
  tiktok: process.env.WAVVY_LIVE_TIKTOK_URL ?? "",
  facebook: process.env.WAVVY_LIVE_FACEBOOK_URL ?? "",
  instagram: process.env.WAVVY_LIVE_INSTAGRAM_URL ?? "",
};
const missingUrls = liveProviders.filter((provider) => !liveUrls[provider]);

describe.skipIf(!runLiveDownloads)(
  "live RapidAPI source media resolution",
  () => {
    it("has a configured public URL for every supported provider", () => {
      expect(
        missingUrls,
        [
          "Set live download URLs before running this suite:",
          "WAVVY_LIVE_YOUTUBE_URL",
          "WAVVY_LIVE_TIKTOK_URL",
          "WAVVY_LIVE_FACEBOOK_URL",
          "WAVVY_LIVE_INSTAGRAM_URL",
        ].join("\n"),
      ).toEqual([]);
    });

    for (const provider of liveProviders) {
      it.skipIf(missingUrls.includes(provider))(
        `resolves ${provider} media from RapidAPI`,
        { timeout: 120_000 },
        async () => {
          const resolved = await resolveRapidApiMedia({
            provider: provider satisfies MediaProvider,
            url: liveUrls[provider],
          });

          expect(resolved.provider).toBe(provider);
          expect(resolved.mediaUrl).toMatch(/^https?:\/\//);
          expect(resolved.filename).toBeTruthy();
        },
      );
    }
  },
);

function loadDotEnv() {
  for (const envPath of [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env"),
  ]) {
    if (existsSync(envPath)) {
      loadDotenv({ path: envPath, override: false });
    }
  }
}
