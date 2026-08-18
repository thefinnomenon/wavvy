import type { AliasSource, Prisma } from "@prisma/client";

import { normalizeSearch } from "@/lib/normalize-search";
import { canonicalTagName } from "@/lib/tags/catalog";

type WavvTagGroup = {
  source: AliasSource;
  tags: string[];
};

export async function replaceWavvTags(
  transaction: Prisma.TransactionClient,
  wavvId: string,
  groups: WavvTagGroup[],
) {
  const sources = [...new Set(groups.map(({ source }) => source))];
  const normalizedTags = groups.flatMap(({ source, tags }) =>
    [...new Set(tags)].flatMap((tag) => {
      const name = canonicalTagName(tag);
      const normalizedName = normalizeSearch(name);
      const slug = normalizedName.replace(/\s+/g, "-");

      return name && slug ? [{ source, slug, name, normalizedName }] : [];
    }),
  );

  await transaction.wavvTag.deleteMany({
    where: {
      wavvId,
      source: {
        in: sources,
      },
    },
  });

  if (!normalizedTags.length) {
    return;
  }

  const tagsBySlug = new Map(
    normalizedTags.map(({ slug, name, normalizedName }) => [
      slug,
      { slug, name, normalizedName },
    ]),
  );

  await transaction.tag.createMany({
    data: [...tagsBySlug.values()],
    skipDuplicates: true,
  });

  const tagRecords = await transaction.tag.findMany({
    where: { slug: { in: [...tagsBySlug.keys()] } },
    select: { id: true, slug: true },
  });
  const tagIdsBySlug = new Map(tagRecords.map(({ id, slug }) => [slug, id]));
  const wavvTagsByKey = new Map(
    normalizedTags.flatMap(({ source, slug }) => {
      const tagId = tagIdsBySlug.get(slug);

      return tagId
        ? [
            [
              `${source}:${tagId}`,
              {
                wavvId,
                tagId,
                source,
              },
            ] as const,
          ]
        : [];
    }),
  );

  await transaction.wavvTag.createMany({
    data: [...wavvTagsByKey.values()],
    skipDuplicates: true,
  });
}
