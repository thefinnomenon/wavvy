import { demoWavvs, getDemoWavvBySlug } from "@/data/demo-waves";
import { prisma } from "@/lib/db/prisma";
import { searchWavvs } from "@/lib/search/wave-search";

export async function getPublishedWavvs() {
  return searchWavvs({ limit: 48 });
}

export async function getWavvBySlug(slug: string) {
  if (!prisma) {
    return getDemoWavvBySlug(slug);
  }

  const wave = await prisma.wavv.findFirst({
    where: {
      slug,
      status: "PUBLISHED",
    },
    include: {
      category: true,
      tags: {
        include: {
          tag: true,
        },
      },
      searchAliases: true,
      situations: true,
    },
  });

  if (!wave) {
    return null;
  }

  return {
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
    status: "PUBLISHED" as const,
  };
}

export async function getRelatedWavvs(slug: string) {
  const current = await getWavvBySlug(slug);

  if (!current) {
    return [];
  }

  if (!prisma) {
    return demoWavvs
      .filter(
        (wave) =>
          wave.slug !== slug && wave.category.slug === current.category.slug,
      )
      .slice(0, 4);
  }

  const result = await searchWavvs({
    categorySlug: current.category.slug,
    limit: 5,
  });

  return result.waves.filter((wave) => wave.slug !== slug).slice(0, 4);
}
