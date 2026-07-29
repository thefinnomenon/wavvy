import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const sourceUrl = "https://www.101soundboards.com";
const defaultInputPath = path.join(
  process.cwd(),
  ".local",
  "imports",
  "101soundboards-100k-boards-filtered-deduped.json",
);
const defaultOutputPath = path.join(
  process.cwd(),
  ".local",
  "imports",
  "101soundboards-bulk-import.json",
);
const defaultConcurrency = 6;
const maxPerPage = 1000;

type FilteredBoardsFile = {
  keptBoards: FilteredBoard[];
};

type FilteredBoard = {
  id: string;
  title: string;
  normalizedTitle?: string;
  plays?: number;
  views?: number;
  url: string;
  imageUrl?: string;
  listingPage?: number;
  soundCount?: number;
  totalSoundFileBytes?: number;
  boardDownloads?: number;
  boardPlaysFromDetail?: number;
  dedupeKey?: string;
};

type BoardApiResponse = {
  data?: BoardApiData;
};

type BoardApiData = {
  id: number;
  board_title: string;
  board_hits: number;
  board_sounds_hits: number;
  board_sounds_downloads: number;
  sounds_count: number;
  sounds_sum_sound_filesize?: number;
  board_image_url_if_exists?: string;
  board_medium_thumbnail_webp_url_if_exists?: string;
  board_medium_thumbnail_url_if_exists?: string;
  board_thumbnail_webp_url_if_exists?: string;
  board_thumbnail_url_if_exists?: string;
  board_image_alt_text?: string;
  link: string;
  sounds: SoundApiData[];
};

type SoundApiData = {
  id: number;
  updated_at?: string;
  uploaded_at?: string;
  board_id: number;
  sound_order?: number;
  sound_transcript?: string;
  sound_hits?: number;
  sound_downloads?: number;
  sound_duration?: number;
  sound_s3?: boolean;
  sound_file_url?: string;
  sound_waveform_url?: string;
  download_url?: string;
  link?: string;
};

type BulkImportBoard = {
  provider: "101soundboards";
  externalId: string;
  title: string;
  normalizedTitle?: string;
  sourceUrl: string;
  coverImageUrl?: string;
  coverAltText?: string;
  plays?: number;
  views?: number;
  downloads?: number;
  soundCount: number;
  scrapedSoundCount: number;
  totalSoundFileBytes?: number;
  listingPage?: number;
  dedupeKey?: string;
};

type BulkImportSound = {
  provider: "101soundboards";
  externalId: string;
  title: string;
  sourceUrl: string;
  sourceBoardId: string;
  sourceBoardTitle: string;
  sourceBoardUrl: string;
  audioUrl?: string;
  audioUrlExpiresAt?: string;
  downloadUrl?: string;
  downloadUrlExpiresAt?: string;
  imageUrl?: string;
  imageAltText?: string;
  waveformUrl?: string;
  durationMs?: number;
  durationSeconds?: number;
  plays?: number;
  downloads?: number;
  order?: number;
  uploadedAt?: string;
  updatedAt?: string;
  tags: string[];
};

type BulkImportOutput = {
  provider: "101soundboards";
  source: string;
  scrapedAt: string;
  inputPath: string;
  rules: {
    boardCoverImageForAllAudios: true;
    maxSoundsPerBoard: number;
  };
  stats: {
    boards: number;
    sounds: number;
    failedBoards: number;
    boardsWithMissingSounds: number;
    soundsWithTags: number;
    uniqueTags: number;
  };
  boards: BulkImportBoard[];
  sounds: BulkImportSound[];
  failures: Array<{
    boardId: string;
    title: string;
    url: string;
    error: string;
  }>;
};

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const inputPath = String(options.input ?? defaultInputPath);
  const outputPath = String(options.output ?? defaultOutputPath);
  const concurrency = Number(options.concurrency ?? defaultConcurrency);
  const input = (await readJson(inputPath)) as FilteredBoardsFile;
  const boards = input.keptBoards ?? [];

  const results = await mapLimit(boards, concurrency, async (board, index) => {
    const label = `${index + 1}/${boards.length}`;

    try {
      const scraped = await scrapeBoard(board);
      console.log(
        `${label} scraped ${scraped.sounds.length}/${scraped.board.soundCount} sounds: ${board.title}`,
      );

      return { ok: true as const, ...scraped };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown scrape error";

      console.warn(`${label} failed ${board.title}: ${message}`);

      return {
        ok: false as const,
        failure: {
          boardId: board.id,
          title: board.title,
          url: board.url,
          error: message,
        },
      };
    }
  });

  const scrapedBoards: BulkImportBoard[] = [];
  const scrapedSounds: BulkImportSound[] = [];
  const failures: BulkImportOutput["failures"] = [];

  for (const result of results) {
    if (result.ok) {
      scrapedBoards.push(result.board);
      scrapedSounds.push(...result.sounds);
    } else {
      failures.push(result.failure);
    }
  }

  const boardsWithMissingSounds = scrapedBoards.filter(
    (board) => board.scrapedSoundCount !== board.soundCount,
  ).length;
  const uniqueTags = new Set(scrapedSounds.flatMap((sound) => sound.tags));

  const output: BulkImportOutput = {
    provider: "101soundboards",
    source: sourceUrl,
    scrapedAt: new Date().toISOString(),
    inputPath: path.relative(process.cwd(), inputPath),
    rules: {
      boardCoverImageForAllAudios: true,
      maxSoundsPerBoard: maxPerPage,
    },
    stats: {
      boards: scrapedBoards.length,
      sounds: scrapedSounds.length,
      failedBoards: failures.length,
      boardsWithMissingSounds,
      soundsWithTags: scrapedSounds.filter((sound) => sound.tags.length > 0)
        .length,
      uniqueTags: uniqueTags.size,
    },
    boards: scrapedBoards,
    sounds: scrapedSounds,
    failures,
  };

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`);

  console.log("");
  console.log(
    `Wrote ${scrapedSounds.length} sounds from ${scrapedBoards.length} boards.`,
  );
  console.log(`Failed boards: ${failures.length}.`);
  console.log(`Boards with missing sounds: ${boardsWithMissingSounds}.`);
  console.log(path.relative(process.cwd(), outputPath));
}

async function scrapeBoard(board: FilteredBoard) {
  const apiUrl = new URL(`/api/v1/boards/${board.id}`, sourceUrl);
  const expectedCount = board.soundCount ?? maxPerPage;

  apiUrl.searchParams.set(
    "per_page",
    String(Math.min(expectedCount, maxPerPage)),
  );
  apiUrl.searchParams.set("page", "1");

  const response = await fetch(apiUrl, {
    headers: {
      accept: "application/json",
      "user-agent": "WavvyMvpImporter/0.1 (+https://wavvy.local)",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const payload = (await response.json()) as BoardApiResponse;

  if (!payload.data) {
    throw new Error("Missing board data");
  }

  const data = payload.data;
  const coverImageUrl =
    data.board_image_url_if_exists ??
    board.imageUrl ??
    data.board_medium_thumbnail_webp_url_if_exists ??
    data.board_medium_thumbnail_url_if_exists ??
    data.board_thumbnail_webp_url_if_exists ??
    data.board_thumbnail_url_if_exists;
  const sourceBoardUrl = absoluteUrl(data.link || board.url);
  const boardTitle = cleanDisplayTitle(data.board_title || board.title);

  return {
    board: {
      provider: "101soundboards",
      externalId: String(data.id || board.id),
      title: boardTitle,
      normalizedTitle: cleanDisplayTitle(board.normalizedTitle ?? boardTitle),
      sourceUrl: sourceBoardUrl,
      coverImageUrl,
      coverAltText: data.board_image_alt_text,
      plays:
        data.board_sounds_hits ?? board.boardPlaysFromDetail ?? board.plays,
      views: data.board_hits ?? board.views,
      downloads: data.board_sounds_downloads ?? board.boardDownloads,
      soundCount: data.sounds_count ?? board.soundCount ?? data.sounds.length,
      scrapedSoundCount: data.sounds.length,
      totalSoundFileBytes:
        data.sounds_sum_sound_filesize ?? board.totalSoundFileBytes,
      listingPage: board.listingPage,
      dedupeKey: board.dedupeKey,
    } satisfies BulkImportBoard,
    sounds: data.sounds.map((sound) =>
      normalizeSound(sound, {
        boardId: String(data.id || board.id),
        boardTitle,
        boardTag: boardTagFromTitle(boardTitle),
        sourceBoardUrl,
        coverImageUrl,
        coverAltText: data.board_image_alt_text,
      }),
    ),
  };
}

function normalizeSound(
  sound: SoundApiData,
  context: {
    boardId: string;
    boardTitle: string;
    boardTag: string;
    sourceBoardUrl: string;
    coverImageUrl?: string;
    coverAltText?: string;
  },
): BulkImportSound {
  const title = cleanDisplayTitle(
    sound.sound_transcript || `Sound ${sound.id}`,
  );
  const parsedTitle = parseTitleTags(title);
  const durationMs =
    typeof sound.sound_duration === "number" ? sound.sound_duration : undefined;

  return {
    provider: "101soundboards",
    externalId: String(sound.id),
    title: parsedTitle.title,
    sourceUrl: absoluteUrl(sound.link || `/sounds/${sound.id}`),
    sourceBoardId: context.boardId,
    sourceBoardTitle: context.boardTitle,
    sourceBoardUrl: context.sourceBoardUrl,
    audioUrl: sound.sound_file_url,
    audioUrlExpiresAt: expiresAt(sound.sound_file_url),
    downloadUrl: sound.download_url
      ? absoluteUrl(sound.download_url)
      : undefined,
    downloadUrlExpiresAt: expiresAt(sound.download_url),
    imageUrl: context.coverImageUrl,
    imageAltText: context.coverAltText,
    waveformUrl: sound.sound_waveform_url,
    durationMs,
    durationSeconds:
      typeof durationMs === "number"
        ? Math.round(durationMs / 100) / 10
        : undefined,
    plays: sound.sound_hits,
    downloads: sound.sound_downloads,
    order: sound.sound_order,
    uploadedAt: sound.uploaded_at,
    updatedAt: sound.updated_at,
    tags: [...new Set([context.boardTag, ...parsedTitle.tags].filter(Boolean))],
  };
}

async function readJson(filePath: string) {
  const response = await import("node:fs/promises").then(({ readFile }) =>
    readFile(filePath, "utf8"),
  );

  return JSON.parse(response) as unknown;
}

async function mapLimit<T, R>(
  items: T[],
  concurrency: number,
  callback: (item: T, index: number) => Promise<R>,
) {
  const output = new Array<R>(items.length);
  let nextIndex = 0;

  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex++;

        output[index] = await callback(items[index], index);
      }
    }),
  );

  return output;
}

function cleanTitle(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function cleanDisplayTitle(value: string) {
  return cleanTitle(value)
    .replace(/\b(?:soundboard|sounds?|sound-boards)\b/gi, "")
    .replace(/\b(?:19|20)\d{2}\b/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\s+([:;,.!?])/g, "$1")
    .replace(/(?:\s*[-:|]\s*)+$/g, "")
    .replace(/^(?:\s*[-:|]\s*)+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTitleTags(value: string) {
  if (!value.includes("#")) {
    return { title: value, tags: [] };
  }

  const [rawTitle, ...rawTags] = value.split("#");
  const title = cleanDisplayTitle(rawTitle) || value;
  const tags = rawTags
    .map(cleanTag)
    .filter(Boolean)
    .filter((tag) => !/^\d+$/.test(tag));

  return { title, tags: [...new Set(tags)] };
}

function boardTagFromTitle(value: string) {
  return cleanTag(value);
}

function cleanTag(value: string) {
  return cleanDisplayTitle(value)
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function absoluteUrl(value: string) {
  return new URL(value, sourceUrl).toString();
}

function expiresAt(value?: string) {
  if (!value) {
    return undefined;
  }

  const expires = new URL(value, sourceUrl).searchParams.get("expires");

  if (!expires) {
    return undefined;
  }

  const seconds = Number(expires);

  if (!Number.isFinite(seconds)) {
    return undefined;
  }

  return new Date(seconds * 1000).toISOString();
}

function parseArgs(args: string[]) {
  const options: Record<string, string | boolean> = {};

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (!arg.startsWith("--")) {
      continue;
    }

    const key = arg.slice(2);
    const next = args[index + 1];

    if (!next || next.startsWith("--")) {
      options[key] = true;
      continue;
    }

    options[key] = next;
    index += 1;
  }

  return options;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
