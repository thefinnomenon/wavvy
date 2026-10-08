import { Prisma } from "@prisma/client";

import { demoWavvs } from "@/data/demo-waves";
import { normalizeSearch, searchMatches } from "@/lib/normalize-search";
import { prisma } from "@/lib/db/prisma";
import {
  equivalentTagNormalizedNames,
  tagSearchTerms,
} from "@/lib/tags/catalog";
import type { Wavv, WavvSearchResult } from "@/lib/waves/types";

export type WavvSearchInput = {
  query?: string;
  categorySlug?: string;
  cursor?: string;
  limit?: number;
  includeTotal?: boolean;
};

export async function searchWavvs({
  query = "",
  categorySlug,
  cursor,
  limit = 24,
  includeTotal = true,
}: WavvSearchInput): Promise<WavvSearchResult> {
  if (prisma) {
    return searchDatabaseWavvs({
      query,
      categorySlug,
      cursor,
      limit,
      includeTotal,
    });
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
  includeTotal = true,
}: Required<Pick<WavvSearchInput, "query" | "limit">> &
  Pick<
    WavvSearchInput,
    "categorySlug" | "cursor" | "includeTotal"
  >): Promise<WavvSearchResult> {
  if (!prisma) {
    return searchDemoWavvs({ query, categorySlug, cursor, limit });
  }

  const normalizedQuery = normalizeSearch(query);

  if (normalizedQuery) {
    try {
      const semanticResult = await searchDatabaseWavvsHybrid({
        query,
        normalizedQuery,
        categorySlug,
        cursor,
        limit,
        includeTotal,
      });

      if (semanticResult) {
        return semanticResult;
      }
    } catch (error) {
      console.error("Semantic search failed; using lexical search.", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return searchDatabaseWavvsLexical({
    query,
    normalizedQuery,
    categorySlug,
    cursor,
    limit,
    includeTotal,
  });
}

async function searchDatabaseWavvsHybrid(input: {
  query: string;
  normalizedQuery: string;
  categorySlug?: string;
  cursor?: string;
  limit: number;
  includeTotal?: boolean;
}): Promise<WavvSearchResult | null> {
  if (!prisma) {
    return null;
  }

  const indexConfig = await prisma.wavvSemanticIndex.findFirst({
    select: {
      embeddingModel: true,
      embeddingDimensions: true,
    },
  });

  if (!indexConfig) {
    return null;
  }

  const { getCachedSemanticQueryEmbedding } =
    await import("@/lib/search/semantic-query");
  const embedding = await getCachedSemanticQueryEmbedding(
    input.normalizedQuery,
    indexConfig.embeddingModel,
    indexConfig.embeddingDimensions,
  );
  const vector = `[${embedding.join(",")}]`;
  const containsQuery = `%${input.query}%`;
  const containsNormalizedQuery = `%${input.normalizedQuery}%`;
  const equivalentTagNames = equivalentTagNormalizedNames(
    input.normalizedQuery,
  );
  const equivalentTagFilter = equivalentTagNames.length
    ? Prisma.sql`OR tag."normalizedName" IN (${Prisma.join(equivalentTagNames)})`
    : Prisma.empty;
  const categoryFilter = input.categorySlug
    ? Prisma.sql`AND category."slug" = ${input.categorySlug}`
    : Prisma.empty;
  const cursorFilter = input.cursor
    ? Prisma.sql`
        WHERE ranked."rank" > COALESCE(
          (SELECT current."rank" FROM ranked current WHERE current."id" = ${input.cursor}),
          0
        )
      `
    : Prisma.empty;
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      slug: string;
      title: string;
      imageKey: string | null;
      audioKey: string;
      videoKey: string | null;
      total: bigint;
    }>
  >(Prisma.sql`
    WITH semantic_candidates AS MATERIALIZED (
      SELECT
        semantic."wavvId",
        1 - (semantic."embedding" <=> ${vector}::vector) AS "semanticScore"
      FROM "WavvSemanticIndex" semantic
      JOIN "Wavv" wavv ON wavv."id" = semantic."wavvId"
      JOIN "Category" category ON category."id" = wavv."categoryId"
      WHERE wavv."status" = 'PUBLISHED'
      ${categoryFilter}
      ORDER BY semantic."embedding" <=> ${vector}::vector
      LIMIT 200
    ),
    lexical_candidates AS (
      SELECT
        wavv."id" AS "wavvId",
        CASE
          WHEN LOWER(wavv."title") = LOWER(${input.query}) THEN 0.35
          WHEN wavv."title" ILIKE ${containsQuery} THEN 0.20
          WHEN wavv."transcript" ILIKE ${containsQuery} THEN 0.14
          WHEN EXISTS (
            SELECT 1
            FROM "SearchAlias" alias
            WHERE alias."wavvId" = wavv."id"
              AND alias."normalizedPhrase" ILIKE ${containsNormalizedQuery}
          ) THEN 0.12
          WHEN EXISTS (
            SELECT 1
            FROM "WavvSituation" situation
            WHERE situation."wavvId" = wavv."id"
              AND situation."normalizedText" ILIKE ${containsNormalizedQuery}
          ) THEN 0.12
          WHEN EXISTS (
            SELECT 1
            FROM "WavvTag" wavv_tag
            JOIN "Tag" tag ON tag."id" = wavv_tag."tagId"
            WHERE wavv_tag."wavvId" = wavv."id"
              AND (
                tag."normalizedName" ILIKE ${containsNormalizedQuery}
                ${equivalentTagFilter}
              )
          ) THEN 0.12
          ELSE 0
        END AS "lexicalScore"
      FROM "Wavv" wavv
      JOIN "Category" category ON category."id" = wavv."categoryId"
      WHERE wavv."status" = 'PUBLISHED'
      ${categoryFilter}
        AND (
          wavv."title" ILIKE ${containsQuery}
          OR wavv."transcript" ILIKE ${containsQuery}
          OR wavv."description" ILIKE ${containsQuery}
          OR wavv."speakerName" ILIKE ${containsQuery}
          OR wavv."sourceName" ILIKE ${containsQuery}
          OR category."name" ILIKE ${containsQuery}
          OR EXISTS (
            SELECT 1
            FROM "SearchAlias" alias
            WHERE alias."wavvId" = wavv."id"
              AND alias."normalizedPhrase" ILIKE ${containsNormalizedQuery}
          )
          OR EXISTS (
            SELECT 1
            FROM "WavvSituation" situation
            WHERE situation."wavvId" = wavv."id"
              AND situation."normalizedText" ILIKE ${containsNormalizedQuery}
          )
          OR EXISTS (
            SELECT 1
            FROM "WavvTag" wavv_tag
            JOIN "Tag" tag ON tag."id" = wavv_tag."tagId"
            WHERE wavv_tag."wavvId" = wavv."id"
              AND (
                tag."normalizedName" ILIKE ${containsNormalizedQuery}
                ${equivalentTagFilter}
              )
          )
        )
    ),
    candidate_ids AS (
      SELECT "wavvId" FROM semantic_candidates
      UNION
      SELECT "wavvId" FROM lexical_candidates
    ),
    scored AS (
      SELECT
        wavv."id",
        wavv."slug",
        wavv."title",
        wavv."imageKey",
        wavv."audioKey",
        wavv."videoKey",
        COALESCE(semantic."semanticScore", 0) * 0.75
          + COALESCE(lexical."lexicalScore", 0) AS score,
        wavv."isFeatured",
        wavv."publishedAt",
        wavv."createdAt"
      FROM candidate_ids candidate
      JOIN "Wavv" wavv ON wavv."id" = candidate."wavvId"
      LEFT JOIN semantic_candidates semantic ON semantic."wavvId" = wavv."id"
      LEFT JOIN lexical_candidates lexical ON lexical."wavvId" = wavv."id"
    ),
    ranked AS (
      SELECT
        scored.*,
        ROW_NUMBER() OVER (
          ORDER BY
            scored.score DESC,
            scored."isFeatured" DESC,
            scored."publishedAt" DESC NULLS LAST,
            scored."createdAt" DESC,
            scored."id"
        ) AS "rank",
        ${input.includeTotal === false ? Prisma.sql`0::bigint` : Prisma.sql`COUNT(*) OVER ()`} AS total
      FROM scored
    )
    SELECT
      ranked."id",
      ranked."slug",
      ranked."title",
      ranked."imageKey",
      ranked."audioKey",
      ranked."videoKey",
      ranked.total
    FROM ranked
    ${cursorFilter}
    ORDER BY ranked."rank"
    LIMIT ${input.limit + 1}
  `);
  const hasMore = rows.length > input.limit;
  const page = hasMore ? rows.slice(0, input.limit) : rows;

  return {
    waves: page.map((wave) => ({
      id: wave.id,
      slug: wave.slug,
      title: wave.title,
      imageUrl: wave.imageKey ? `/media/${wave.imageKey}` : undefined,
      audioUrl: `/media/${wave.audioKey}`,
      videoUrl: wave.videoKey ? `/media/${wave.videoKey}` : undefined,
    })),
    nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
    total: Number(rows[0]?.total ?? 0),
    source: "database",
  };
}

async function searchDatabaseWavvsLexical(input: {
  query: string;
  normalizedQuery: string;
  categorySlug?: string;
  cursor?: string;
  limit: number;
  includeTotal?: boolean;
}): Promise<WavvSearchResult> {
  if (!prisma) {
    return searchDemoWavvs(input);
  }

  const { query, normalizedQuery, categorySlug, cursor, limit } = input;
  const equivalentTagNames = equivalentTagNormalizedNames(normalizedQuery);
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
                    OR: [
                      {
                        normalizedName: {
                          contains: normalizedQuery,
                          mode: "insensitive",
                        },
                      },
                      ...(equivalentTagNames.length
                        ? [
                            {
                              normalizedName: {
                                in: equivalentTagNames,
                              },
                            },
                          ]
                        : []),
                    ],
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
    input.includeTotal === false
      ? Promise.resolve(0)
      : prisma.wavv.count({ where }),
  ]);

  const hasMore = waves.length > limit;
  const page = hasMore ? waves.slice(0, limit) : waves;

  return {
    waves: page.map((wave) => ({
      id: wave.id,
      slug: wave.slug,
      title: wave.title,
      imageUrl: wave.imageKey ? `/media/${wave.imageKey}` : undefined,
      audioUrl: `/media/${wave.audioKey}`,
      videoUrl: wave.videoKey ? `/media/${wave.videoKey}` : undefined,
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
    ...wave.tags.flatMap(tagSearchTerms),
    ...wave.searchAliases,
    ...wave.situations,
  ];
}
