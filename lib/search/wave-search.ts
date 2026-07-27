import type { Prisma } from "@prisma/client";

import { demoWavvs } from "@/data/demo-waves";
import { normalizeSearch, searchMatches } from "@/lib/normalize-search";
import { prisma } from "@/lib/db/prisma";
import type { Wavv, WavvSearchResult } from "@/lib/waves/types";

export type WavvSearchInput = {
  query?: string;
  categorySlug?: string;
  cursor?: string;
  limit?: number;
};

export async function searchWavvs({
  query = "",
  categorySlug,
  cursor,
  limit = 24,
}: WavvSearchInput): Promise<WavvSearchResult> {
  if (prisma) {
    return searchDatabaseWavvs({ query, categorySlug, cursor, limit });
  }

  return searchDemoWavvs({ query, categorySlug, cursor, limit });
}

export function searchDemoWavvs({
  query = "",
  categorySlug,
  cursor,
  limit = 24,
}: WavvSearchInput): WavvSearchResult {
  const start = cursor ? Number(cursor) : 0;
  const filtered = demoWavvs.filter((wave) => {
    if (categorySlug && wave.category.slug !== categorySlug) {
      return false;
    }

    return searchMatches(query, getWavvSearchValues(wave));
  });
  const waves = filtered.slice(start, start + limit);
  const next = start + limit < filtered.length ? String(start + limit) : null;

  return {
    waves,
    nextCursor: next,
    total: filtered.length,
    source: "demo",
  };
}

async function searchDatabaseWavvs({
  query = "",
  categorySlug,
  cursor,
  limit = 24,
}: Required<Pick<WavvSearchInput, "query" | "limit">> &
  Pick<WavvSearchInput, "categorySlug" | "cursor">): Promise<WavvSearchResult> {
  if (!prisma) {
    return searchDemoWavvs({ query, categorySlug, cursor, limit });
  }

  const normalizedQuery = normalizeSearch(query);
  const where: Prisma.WavvWhereInput = {
    status: "PUBLISHED",
    ...(categorySlug
      ? {
          category: {
            slug: categorySlug,
          },
        }
      : {}),
    ...(normalizedQuery
      ? {
          OR: [
            { title: { contains: query, mode: "insensitive" } },
            { transcript: { contains: query, mode: "insensitive" } },
            { description: { contains: query, mode: "insensitive" } },
            { speakerName: { contains: query, mode: "insensitive" } },
            { sourceName: { contains: query, mode: "insensitive" } },
            { sourceUrl: { contains: query, mode: "insensitive" } },
            { category: { name: { contains: query, mode: "insensitive" } } },
            {
              tags: {
                some: {
                  tag: {
                    normalizedName: {
                      contains: normalizedQuery,
                      mode: "insensitive",
                    },
                  },
                },
              },
            },
            {
              searchAliases: {
                some: {
                  normalizedPhrase: {
                    contains: normalizedQuery,
                    mode: "insensitive",
                  },
                },
              },
            },
            {
              situations: {
                some: {
                  normalizedText: {
                    contains: normalizedQuery,
                    mode: "insensitive",
                  },
                },
              },
            },
          ],
        }
      : {}),
  };

  const [waves, total] = await Promise.all([
    prisma.wavv.findMany({
      where,
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [
        { isFeatured: "desc" },
        { publishedAt: "desc" },
        { createdAt: "desc" },
      ],
      include: {
        category: true,
        tags: {
          include: {
            tag: true,
          },
          take: 6,
        },
        searchAliases: true,
        situations: true,
      },
    }),
    prisma.wavv.count({ where }),
  ]);

  const hasMore = waves.length > limit;
  const page = hasMore ? waves.slice(0, limit) : waves;

  return {
    waves: page.map((wave) => ({
      id: wave.id,
      slug: wave.slug,
      title: wave.title,
      transcript: wave.transcript ?? undefined,
      description: wave.description ?? undefined,
      language: wave.language,
      category: wave.category,
      tags: wave.tags.map(({ tag }) => tag.name),
      searchAliases: wave.searchAliases.map((alias) => alias.phrase),
      situations: wave.situations.map((situation) => situation.text),
      speakerName: wave.speakerName ?? undefined,
      sourceName: wave.sourceName ?? undefined,
      sourceUrl: wave.sourceUrl ?? undefined,
      imageUrl: wave.imageKey ? `/media/${wave.imageKey}` : undefined,
      audioUrl: `/media/${wave.audioKey}`,
      videoUrl: wave.videoKey ? `/media/${wave.videoKey}` : undefined,
      durationSeconds: wave.durationSeconds,
      isFeatured: wave.isFeatured,
      isTrending: wave.isTrending,
      status: "PUBLISHED",
    })),
    nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
    total,
    source: "database",
  };
}

export function getWavvSearchValues(wave: Wavv) {
  return [
    wave.title,
    wave.transcript ?? "",
    wave.description ?? "",
    wave.category.name,
    wave.speakerName ?? "",
    wave.sourceName ?? "",
    wave.sourceUrl ?? "",
    ...wave.tags,
    ...wave.searchAliases,
    ...wave.situations,
  ];
}
