import { cache } from "react";
import { unstable_cache } from "next/cache";

import { demoWavvs, getDemoWavvBySlug } from "@/data/demo-waves";
import {
  HOMEPAGE_WAVVS_CACHE_TAG,
  wavvDetailCacheTag,
} from "@/lib/cache/wavvs";
import { prisma } from "@/lib/db/prisma";
import { databaseCacheNamespace } from "@/lib/env/runtime-isolation";
import { serverEnv } from "@/lib/env/server";
import type { Locale } from "@/lib/i18n/config";
import { publicTagNames } from "@/lib/tag-provenance";
import { localizedTagName } from "@/lib/tags/catalog";
import type { WavvSearchResult } from "@/lib/waves/types";

const WAVV_CACHE_NAMESPACE = databaseCacheNamespace({
  databaseUrl: serverEnv.DATABASE_URL,
  nodeEnv: process.env.NODE_ENV,
});

const getCachedHomepageWavvs = unstable_cache(
  async (): Promise<WavvSearchResult> => {
    if (!prisma) {
      const waves = demoWavvs.slice(0, 25);

      return {
        waves,
        nextCursor: null,
        total: demoWavvs.length,
        source: "demo",
      };
    }

    const [waves, total] = await Promise.all([
      prisma.wavv.findMany({
        where: { status: "PUBLISHED" },
        take: 25,
        orderBy: [
          { playCount: "desc" },
          { audioShareCount: "desc" },
          { videoShareCount: "desc" },
          { publishedAt: "desc" },
          { id: "desc" },
        ],
        select: {
          id: true,
          slug: true,
          title: true,
          imageKey: true,
          audioKey: true,
          videoKey: true,
        },
      }),
      prisma.wavv.count({
        where: { status: "PUBLISHED" },
      }),
    ]);

    return {
      waves: waves.map((wave) => ({
        id: wave.id,
        slug: wave.slug,
        title: wave.title,
        imageUrl: wave.imageKey ? `/media/${wave.imageKey}` : undefined,
        audioUrl: `/media/${wave.audioKey}`,
        videoUrl: wave.videoKey ? `/media/${wave.videoKey}` : undefined,
      })),
      nextCursor: null,
      total,
      source: "database",
    };
  },
  ["homepage-popular-wavvs-v2", WAVV_CACHE_NAMESPACE],
  {
    revalidate: 60 * 60 * 24,
    tags: [HOMEPAGE_WAVVS_CACHE_TAG],
  },
);

export async function getHomepageWavvs() {
  return getCachedHomepageWavvs();
}

async function findWavvBySlug(slug: string, locale: Locale) {
  if (!prisma) {
    const wave = getDemoWavvBySlug(slug);
    return wave
      ? {
          ...wave,
          tags: wave.tags.map((tag) => localizedTagName(tag, locale)),
        }
      : undefined;
  }

  const wave = await prisma.wavv.findFirst({
    relationLoadStrategy: "join",
    where: {
      slug,
      status: "PUBLISHED",
    },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      imageKey: true,
      audioKey: true,
      videoKey: true,
      tags: {
        where: {
          source: {
            not: "AI",
          },
        },
        select: {
          source: true,
          tag: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  });

  if (!wave) {
    return null;
  }

  return {
    id: wave.id,
    slug: wave.slug,
    title: wave.title,
    description: wave.description ?? undefined,
    tags: publicTagNames(wave.tags, locale),
    imageUrl: wave.imageKey ? `/media/${wave.imageKey}` : undefined,
    audioUrl: `/media/${wave.audioKey}`,
    videoUrl: wave.videoKey ? `/media/${wave.videoKey}` : undefined,
  };
}

export const getWavvBySlug = cache(async (slug: string, locale: Locale) =>
  unstable_cache(
    () => findWavvBySlug(slug, locale),
    ["wavv-detail", WAVV_CACHE_NAMESPACE, slug, locale],
    {
      tags: [wavvDetailCacheTag(slug)],
    },
  )(),
);
