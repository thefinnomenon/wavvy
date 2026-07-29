import { PrismaClient } from "@prisma/client";

import { demoCategories, demoWavvs } from "../data/demo-waves";
import { normalizeSearch } from "../lib/normalize-search";

const prisma = new PrismaClient();

async function main() {
  const admin = await prisma.user.upsert({
    where: { email: "admin@wavvy.local" },
    update: {},
    create: {
      email: "admin@wavvy.local",
      name: "Wavvy Admin",
      emailVerified: true,
      role: "ADMIN",
    },
  });

  for (const category of demoCategories) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      update: {
        name: category.name,
        description: category.description,
      },
      create: {
        slug: category.slug,
        name: category.name,
        description: category.description,
      },
    });
  }

  for (const wave of demoWavvs) {
    const category = await prisma.category.findUniqueOrThrow({
      where: { slug: wave.category.slug },
    });

    const record = await prisma.wavv.upsert({
      where: { slug: wave.slug },
      update: {
        title: wave.title,
        transcript: wave.transcript,
        description: wave.description,
        language: wave.language,
        categoryId: category.id,
        audioKey: "demo-reaction.mp3",
        videoKey: wave.videoUrl ? "demo-reaction.mp4" : null,
        durationSeconds: wave.durationSeconds,
        status: "PUBLISHED",
        isFeatured: wave.isFeatured,
        isTrending: wave.isTrending,
        publishedAt: new Date(),
      },
      create: {
        slug: wave.slug,
        title: wave.title,
        transcript: wave.transcript,
        description: wave.description,
        language: wave.language,
        categoryId: category.id,
        uploaderId: admin.id,
        audioKey: "demo-reaction.mp3",
        videoKey: wave.videoUrl ? "demo-reaction.mp4" : null,
        durationSeconds: wave.durationSeconds,
        status: "PUBLISHED",
        isFeatured: wave.isFeatured,
        isTrending: wave.isTrending,
        publishedAt: new Date(),
      },
    });

    for (const tag of wave.tags) {
      const tagRecord = await prisma.tag.upsert({
        where: { slug: normalizeSearch(tag).replace(/\s+/g, "-") },
        update: {},
        create: {
          slug: normalizeSearch(tag).replace(/\s+/g, "-"),
          name: tag,
          normalizedName: normalizeSearch(tag),
        },
      });

      await prisma.wavvTag.upsert({
        where: {
          wavvId_tagId_source: {
            wavvId: record.id,
            tagId: tagRecord.id,
            source: "IMPORTED",
          },
        },
        update: {},
        create: {
          wavvId: record.id,
          tagId: tagRecord.id,
          source: "IMPORTED",
        },
      });
    }

    for (const alias of wave.searchAliases) {
      await prisma.searchAlias.upsert({
        where: {
          id: `${record.id}:${normalizeSearch(alias)}`,
        },
        update: {},
        create: {
          id: `${record.id}:${normalizeSearch(alias)}`,
          wavvId: record.id,
          phrase: alias,
          normalizedPhrase: normalizeSearch(alias),
          source: "IMPORTED",
        },
      });
    }
  }

  const submission = await prisma.submission.create({
    data: {
      userId: admin.id,
      type: "MEDIA_URL",
      sourceUrl: "https://example.com/demo.mp3",
      detectedProvider: "direct-audio",
      status: "READY_FOR_REVIEW",
      submittedTitle: "Pending demo Wavv",
    },
  });

  await prisma.processingJob.create({
    data: {
      type: "ENCODE_VIDEO",
      status: "FAILED",
      submissionId: submission.id,
      input: { reason: "seed failure example" },
      errorMessage: "FFmpeg worker is not configured in seed environment.",
    },
  });

  await prisma.importBatch.create({
    data: {
      name: "Seed direct media batch",
      sourceType: "DIRECT_MEDIA_URLS",
      sourceUrl: "https://example.com/list.txt",
      defaultLanguage: "pt-BR",
      status: "READY_FOR_REVIEW",
      candidateCount: 2,
      createdById: admin.id,
      candidates: {
        create: [
          { title: "Imported candidate one", status: "READY_FOR_REVIEW" },
          { title: "Imported candidate two", status: "REJECTED" },
        ],
      },
    },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
