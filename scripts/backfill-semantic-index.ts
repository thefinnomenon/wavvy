import { config as loadDotenv } from "dotenv";

loadDotenv({ path: ".env", override: false });
loadDotenv({ path: ".env.local", override: true });
process.env.WAVVY_WORKER = "1";

const defaultConcurrency = 5;
const selectionPageSize = 1_000;

type Options = {
  apply: boolean;
  force: boolean;
  limit?: number;
  slugs: string[];
  concurrency: number;
};

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY;
  const { requirePrisma } = await import("@/lib/db/prisma");
  const prisma = requirePrisma();
  const { isSemanticTranscriptEligible } =
    await import("@/lib/ai/semantic-index");
  const wavvs: Array<{
    id: string;
    slug: string;
    title: string;
    transcript: string | null;
    language: string;
    sourceName: string | null;
    tags: Array<{ tag: { name: string } }>;
  }> = [];
  let cursor: string | undefined;
  let skippedIneligible = 0;

  while (options.limit === undefined || wavvs.length < options.limit) {
    const page = await prisma.wavv.findMany({
      where: {
        transcript: { not: null },
        ...(options.slugs.length ? { slug: { in: options.slugs } } : {}),
        ...(!options.force ? { semanticIndex: null } : {}),
      },
      orderBy: { id: "asc" },
      take: selectionPageSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        slug: true,
        title: true,
        transcript: true,
        language: true,
        sourceName: true,
        tags: {
          select: {
            tag: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    for (const wavv of page) {
      if (!isSemanticTranscriptEligible(wavv.transcript ?? "")) {
        skippedIneligible += 1;
        continue;
      }

      wavvs.push(wavv);

      if (options.limit !== undefined && wavvs.length >= options.limit) {
        break;
      }
    }

    if (page.length < selectionPageSize) {
      break;
    }

    cursor = page.at(-1)?.id;

    if (!cursor) {
      break;
    }
  }

  console.log(
    `${options.apply ? "Indexing" : "Dry run:"} ${wavvs.length} Wavvs for semantic search.`,
  );
  console.log(
    `Skipped ${skippedIneligible} records with empty or no-speech placeholder transcripts.`,
  );

  if (!options.apply) {
    console.log(
      "No API calls or database writes were made. Pass --apply to generate metadata and embeddings.",
    );
    await prisma.$disconnect();
    return;
  }

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY or AI_API_KEY is required with --apply.");
  }

  const { generateSemanticEnrichment, persistSemanticEnrichment } =
    await import("@/lib/ai/wavv-enrichment");
  let updated = 0;
  let failed = 0;
  let fatalMessage: string | undefined;

  await runWithConcurrency(
    wavvs,
    options.concurrency,
    async (wavv, index) => {
      const label = `${index + 1}/${wavvs.length} ${wavv.slug}`;

      try {
        const transcript = wavv.transcript?.trim();

        if (!transcript) {
          throw new Error("A non-empty transcript is required.");
        }

        const currentTags = [...new Set(wavv.tags.map(({ tag }) => tag.name))];
        const enrichment = await generateSemanticEnrichment({
          apiKey,
          title: wavv.title,
          transcript,
          currentTags,
          sourceName: wavv.sourceName,
          metadataModel: process.env.AI_MODEL,
          embeddingModel: process.env.EMBEDDING_MODEL,
        });

        await prisma.$transaction(async (transaction) => {
          await persistSemanticEnrichment(transaction, {
            wavvId: wavv.id,
            currentLanguage: wavv.language,
            enrichment,
          });
        });

        updated += 1;
        console.log(
          `${label}: indexed aliases=${enrichment.metadata.searchAliases.length} situations=${enrichment.metadata.situations.length} tags=${enrichment.metadata.tags.join(",") || "none"}`,
        );
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`${label}: failed: ${message}`);

        if (isQuotaExhausted(message)) {
          fatalMessage =
            "OpenAI quota is exhausted. Restore billing or quota, then rerun this command; completed records will be skipped.";
        }
      }
    },
    () => fatalMessage !== undefined,
  );

  console.log(`Done. updated=${updated} failed=${failed}`);
  await prisma.$disconnect();

  if (fatalMessage) {
    throw new Error(fatalMessage);
  }

  if (failed) {
    process.exitCode = 1;
  }
}

function parseOptions(args: string[]): Options {
  const options: Options = {
    apply: false,
    force: false,
    slugs: [],
    concurrency: defaultConcurrency,
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (argument === "--apply") {
      options.apply = true;
    } else if (argument === "--force") {
      options.force = true;
    } else if (argument === "--limit") {
      options.limit = positiveInteger(args[++index], "--limit");
    } else if (argument === "--slugs") {
      options.slugs = requiredValue(args[++index], "--slugs")
        .split(",")
        .map((slug) => slug.trim())
        .filter(Boolean);
    } else if (argument === "--concurrency") {
      options.concurrency = positiveInteger(args[++index], "--concurrency");
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  return options;
}

function positiveInteger(value: string | undefined, flag: string) {
  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${flag} must be a positive integer.`);
  }

  return parsed;
}

function requiredValue(value: string | undefined, flag: string) {
  if (!value || value.startsWith("--")) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<void>,
  shouldStop: () => boolean = () => false,
) {
  let nextIndex = 0;

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (nextIndex < items.length && !shouldStop()) {
        const index = nextIndex;
        nextIndex += 1;
        await task(items[index], index);
      }
    }),
  );
}

function isQuotaExhausted(message: string) {
  return /exceeded your current quota|billing details/i.test(message);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
