import { config as loadDotenv } from "dotenv";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

loadDotenv({ path: ".env.r2-bulk.local", override: true });
loadDotenv({ path: ".env.vercel.local" });
loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });
dropVercelSensitivePlaceholders();
process.env.WAVVY_WORKER = "1";

const execFileAsync = promisify(execFile);
const provider = "101soundboards";
const cleanedFingerprintPrefix = "101wm:v1:";
const defaultConcurrency = 6;
const analysisSeconds = 2.5;
const sampleRate = 16_000;
const frameMs = 20;
const reportPath =
  ".local/imports/101soundboards-watermark-cleanup-report.json";

type Options = {
  apply: boolean;
  force: boolean;
  limit: number;
  offset: number;
  concurrency: number;
  minTemplateMatches: number;
  minTemplateBoards: number;
  verbose: boolean;
  slug?: string;
  id?: string;
  sourceName?: string;
};

type WavvForCleanup = {
  id: string;
  slug: string;
  title: string;
  sourceName: string | null;
  sourceUrl: string | null;
  audioKey: string;
  durationSeconds: number;
  audioFingerprint: string | null;
};

type Detection = {
  shouldTrim: boolean;
  confidence: number;
  trimStartSeconds: number;
  thresholdDb: number;
  segments: Segment[];
  reason: string;
  templateKey?: string;
  source?: "waveform" | "source-metadata";
};

type Segment = {
  type: "sound" | "silence";
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  peakDb: number;
};

type SoundboardsSoundApiResponse = {
  data?: {
    id?: number | string;
    sound_duration?: number | string | null;
    sound_meta_tag?: number | string | null;
  };
};

type Result = {
  id: string;
  slug: string;
  title: string;
  sourceName: string | null;
  durationSeconds: number;
  action: "cleaned" | "would-clean" | "skipped" | "failed";
  reason: string;
  confidence?: number;
  trimStartSeconds?: number;
  newDurationSeconds?: number;
  templateKey?: string;
  templateMatches?: number;
  templateBoards?: number;
  audioKey: string;
  sourceUrl: string | null;
};

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { requirePrisma } = await import("@/lib/db/prisma");
  const { mediaStorage } = await import("@/lib/storage/media-storage");
  const prisma = requirePrisma();
  const where = {
    sourcePlatform: provider,
    ...(options.slug ? { slug: options.slug } : {}),
    ...(options.id ? { id: options.id } : {}),
    ...(options.sourceName ? { sourceName: options.sourceName } : {}),
    ...(!options.force
      ? {
          OR: [
            { audioFingerprint: null },
            {
              audioFingerprint: {
                not: { startsWith: cleanedFingerprintPrefix },
              },
            },
          ],
        }
      : {}),
  };
  const queryLimit = Number.isFinite(options.limit) ? options.limit : undefined;
  const wavvs = await prisma.wavv.findMany({
    where,
    select: {
      id: true,
      slug: true,
      title: true,
      sourceName: true,
      sourceUrl: true,
      audioKey: true,
      durationSeconds: true,
      audioFingerprint: true,
    },
    orderBy: [{ playCount: "desc" }, { createdAt: "asc" }],
    skip: options.offset,
    ...(queryLimit !== undefined ? { take: queryLimit } : {}),
  });

  console.log(
    `${options.apply ? "Cleaning" : "Dry run for"} ${wavvs.length} current 101soundboards Wavvs.`,
  );

  if (!options.apply) {
    console.log(
      "Pass --apply to back up originals and overwrite cleaned audio.",
    );
  }

  const analysisResults = await runWithConcurrency(
    wavvs,
    options.concurrency,
    async (wavv, index) => {
      const result = await processWavv(wavv, { ...options, apply: false });
      logProgress("analyzed", wavv, result, index, wavvs.length, options);
      return result;
    },
  );
  const templateStats = buildTemplateStats(analysisResults);
  const allowedTemplateKeys = new Set(
    [...templateStats.entries()]
      .filter(
        ([, stats]) =>
          stats.matches >= options.minTemplateMatches &&
          stats.boards.size >= options.minTemplateBoards,
      )
      .map(([templateKey]) => templateKey),
  );
  const filteredAnalysisResults = analysisResults.map((result) =>
    filterResultByTemplate(result, templateStats, allowedTemplateKeys),
  );
  const targetIds = new Set(
    filteredAnalysisResults
      .filter((result) => result.action === "would-clean")
      .map((result) => result.id),
  );
  const results = options.apply
    ? await runWithConcurrency(
        wavvs.filter((wavv) => targetIds.has(wavv.id)),
        options.concurrency,
        async (wavv, index) => {
          const result = await processWavv(wavv, options, allowedTemplateKeys);
          logProgress("cleaned", wavv, result, index, targetIds.size, options);
          return result;
        },
      )
    : filteredAnalysisResults;

  const summary = summarizeResults(results);
  await writeFile(
    reportPath,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        options: {
          apply: options.apply,
          force: options.force,
          limit: options.limit,
          offset: options.offset,
          minTemplateMatches: options.minTemplateMatches,
          minTemplateBoards: options.minTemplateBoards,
        },
        summary,
        templateSummary: [...templateStats.entries()]
          .map(([templateKey, stats]) => ({
            templateKey,
            matches: stats.matches,
            boards: stats.boards.size,
            allowed: allowedTemplateKeys.has(templateKey),
          }))
          .sort((a, b) => b.matches - a.matches)
          .slice(0, 50),
        results,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Report written to ${reportPath}`);
  console.log(JSON.stringify(summary, null, 2));

  await prisma.$disconnect();
}

async function processWavv(
  wavv: WavvForCleanup,
  options: Options,
  allowedTemplateKeys?: Set<string>,
): Promise<Result> {
  try {
    if (
      !options.force &&
      wavv.audioFingerprint?.startsWith(cleanedFingerprintPrefix)
    ) {
      return baseResult(wavv, "skipped", "already cleaned");
    }

    const { mediaStorage } = await import("@/lib/storage/media-storage");
    const object = await mediaStorage.getObject({ key: wavv.audioKey });
    const originalAudio = new Uint8Array(
      await new Response(object.body).arrayBuffer(),
    );
    const originalHash = sha256(originalAudio);
    const tempDirectory = await mkdtemp(join(tmpdir(), "wavvy-101wm-"));

    try {
      const inputPath = join(tempDirectory, "input.mp3");
      const outputPath = join(tempDirectory, "cleaned.mp3");
      await writeFile(inputPath, originalAudio);

      const pcm = await decodePcm(inputPath);
      let detection = detectIntroWatermark(pcm, wavv.durationSeconds);

      if (!detection.shouldTrim) {
        const sourceMetadataDetection = await detectSourceMetadataSkip(
          wavv,
          detection,
        );

        if (sourceMetadataDetection.shouldTrim) {
          detection = sourceMetadataDetection;
        }
      }

      if (!detection.shouldTrim) {
        return {
          ...baseResult(wavv, "skipped", detection.reason),
          confidence: detection.confidence,
          trimStartSeconds: detection.trimStartSeconds,
          templateKey: detection.templateKey,
        };
      }

      if (
        allowedTemplateKeys &&
        detection.source !== "source-metadata" &&
        (!detection.templateKey ||
          !allowedTemplateKeys.has(detection.templateKey))
      ) {
        return {
          ...baseResult(wavv, "skipped", "uncommon intro fingerprint cluster"),
          confidence: detection.confidence,
          trimStartSeconds: detection.trimStartSeconds,
          templateKey: detection.templateKey,
        };
      }

      if (!options.apply) {
        return {
          ...baseResult(wavv, "would-clean", "high-confidence intro tone"),
          reason: detection.reason,
          confidence: detection.confidence,
          trimStartSeconds: detection.trimStartSeconds,
          templateKey: detection.templateKey,
          newDurationSeconds: roundDuration(
            Math.max(0.1, wavv.durationSeconds - detection.trimStartSeconds),
          ),
        };
      }

      await trimAudio({
        inputPath,
        outputPath,
        trimStartSeconds: detection.trimStartSeconds,
      });
      const cleanedAudio = await readFile(outputPath);
      const cleanedDuration = roundDuration(await probeDuration(outputPath));
      const backupKey = `backups/101soundboards-watermarks/${wavv.id}/audio.${originalHash.slice(0, 16)}.mp3`;

      await mediaStorage.putObject({
        key: backupKey,
        body: originalAudio,
        contentType: object.contentType ?? "audio/mpeg",
      });
      await mediaStorage.putObject({
        key: wavv.audioKey,
        body: cleanedAudio,
        contentType: "audio/mpeg",
      });

      const { requirePrisma } = await import("@/lib/db/prisma");
      const prisma = requirePrisma();
      await prisma.wavv.update({
        where: { id: wavv.id },
        data: {
          durationSeconds: cleanedDuration,
          contentHash: sha256(cleanedAudio),
          audioFingerprint: `${cleanedFingerprintPrefix}trim=${detection.trimStartSeconds.toFixed(3)};method=${detection.source ?? "waveform"};orig=${originalHash.slice(0, 16)}`,
        },
      });

      return {
        ...baseResult(wavv, "cleaned", detection.reason),
        confidence: detection.confidence,
        trimStartSeconds: detection.trimStartSeconds,
        templateKey: detection.templateKey,
        newDurationSeconds: cleanedDuration,
      };
    } finally {
      await rm(tempDirectory, { recursive: true, force: true });
    }
  } catch (error) {
    return baseResult(
      wavv,
      "failed",
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function decodePcm(inputPath: string) {
  const { stdout } = await execFileAsync(
    "ffmpeg",
    [
      "-hide_banner",
      "-nostats",
      "-loglevel",
      "error",
      "-t",
      String(analysisSeconds),
      "-i",
      inputPath,
      "-ac",
      "1",
      "-ar",
      String(sampleRate),
      "-f",
      "s16le",
      "pipe:1",
    ],
    {
      encoding: "buffer",
      maxBuffer: sampleRate * analysisSeconds * 2 + 1024 * 64,
    },
  );

  return stdout as Buffer;
}

function detectIntroWatermark(
  pcm: Buffer,
  fullDurationSeconds: number,
): Detection {
  const frameSamples = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const frameCount = Math.floor(pcm.length / 2 / frameSamples);
  const frames = Array.from({ length: frameCount }, (_, index) => {
    let sumSquares = 0;
    let peak = 0;
    const startSample = index * frameSamples;

    for (let sampleIndex = 0; sampleIndex < frameSamples; sampleIndex += 1) {
      const value = pcm.readInt16LE((startSample + sampleIndex) * 2) / 32768;
      sumSquares += value * value;
      peak = Math.max(peak, Math.abs(value));
    }

    const rms = Math.sqrt(sumSquares / frameSamples);
    return {
      startSeconds: startSample / sampleRate,
      endSeconds: (startSample + frameSamples) / sampleRate,
      db: amplitudeToDb(rms),
      peakDb: amplitudeToDb(peak),
    };
  });

  if (frames.length < 8) {
    return noTrim("too short to analyze", [], -48);
  }

  const frameDbs = frames.map((frame) => frame.db).sort((a, b) => a - b);
  const noiseFloorDb = percentile(frameDbs, 0.2);
  const peakDb = Math.max(...frames.map((frame) => frame.peakDb));
  const thresholdDb = Math.min(-28, Math.max(-40, noiseFloorDb + 18));

  if (peakDb < -35) {
    return noTrim("quiet audio", [], thresholdDb);
  }

  const active = frames.map((frame) => frame.db >= thresholdDb);
  const segments = compactSegments(frames, active);
  const firstSound = segments.find((segment) => segment.type === "sound");
  const firstSoundIndex = firstSound ? segments.indexOf(firstSound) : -1;
  const followingSilence =
    firstSoundIndex >= 0 ? segments[firstSoundIndex + 1] : undefined;
  const secondSound =
    firstSoundIndex >= 0
      ? segments
          .slice(firstSoundIndex + 2)
          .find((segment) => segment.type === "sound")
      : undefined;

  if (!firstSound || !followingSilence || !secondSound) {
    return noTrim("missing intro-tone pattern", segments, thresholdDb);
  }

  const trimStartSeconds = secondSound.startSeconds;
  const leadSilenceSeconds = firstSound.startSeconds;
  const firstSoundDuration = firstSound.durationSeconds;
  const followingSilenceSeconds = followingSilence.durationSeconds;

  const hasDelayedIntroTone =
    firstSound.startSeconds <= 1.05 &&
    leadSilenceSeconds >= 0.45 &&
    followingSilenceSeconds >= 0.08;

  if (firstSound.startSeconds > 0.65 && !hasDelayedIntroTone) {
    return noTrim("first sound starts too late", segments, thresholdDb);
  }

  if (firstSoundDuration < 0.12 || firstSoundDuration > 0.72) {
    return noTrim("first sound is not watermark-sized", segments, thresholdDb);
  }

  if (firstSound.endSeconds > 1.45) {
    return noTrim("intro sound ends too late", segments, thresholdDb);
  }

  if (followingSilenceSeconds < 0.1) {
    return noTrim(
      "not enough silence after intro sound",
      segments,
      thresholdDb,
    );
  }

  const hasLongPostToneSilence = followingSilenceSeconds >= 0.5;
  const maxTrimStartSeconds = hasLongPostToneSilence ? 2.6 : 1.7;

  if (
    trimStartSeconds > Math.min(maxTrimStartSeconds, fullDurationSeconds - 0.25)
  ) {
    return noTrim(
      "trim point is too deep into the clip",
      segments,
      thresholdDb,
    );
  }

  if (fullDurationSeconds - trimStartSeconds < 0.3) {
    return noTrim("trim would leave too little audio", segments, thresholdDb);
  }

  let confidence = 0.68;
  if (leadSilenceSeconds >= 0.08) confidence += 0.07;
  if (followingSilenceSeconds >= 0.16) confidence += 0.08;
  if (followingSilenceSeconds >= 0.5) confidence += 0.05;
  if (firstSoundDuration >= 0.18 && firstSoundDuration <= 0.5)
    confidence += 0.08;
  if (trimStartSeconds <= 1.15) confidence += 0.06;
  if (firstSound.peakDb - thresholdDb >= 12) confidence += 0.03;
  confidence = Math.min(0.98, confidence);

  if (confidence < 0.82) {
    return {
      shouldTrim: false,
      confidence,
      trimStartSeconds,
      thresholdDb,
      segments,
      reason: "confidence below threshold",
      templateKey: fingerprintIntroTone(pcm, firstSound),
    };
  }

  return {
    shouldTrim: true,
    confidence,
    trimStartSeconds,
    thresholdDb,
    segments,
    reason: "high-confidence intro tone",
    templateKey: fingerprintIntroTone(pcm, firstSound),
    source: "waveform",
  };
}

async function detectSourceMetadataSkip(
  wavv: WavvForCleanup,
  fallbackDetection: Detection,
): Promise<Detection> {
  const soundId = parseSoundboardsSoundId(wavv.sourceUrl);

  if (!soundId) {
    return fallbackDetection;
  }

  try {
    const response = await fetch(
      `https://www.101soundboards.com/api/v1/sounds/${soundId}`,
      {
        headers: {
          accept: "application/json",
          "user-agent": "Wavvy 101soundboards cleanup",
        },
      },
    );

    if (!response.ok) {
      return {
        ...fallbackDetection,
        reason: `101soundboards metadata fetch failed: HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as SoundboardsSoundApiResponse;
    const sound = payload.data;
    const apiSoundId = Number(sound?.id ?? soundId);
    const metadataTag = Number(sound?.sound_meta_tag);
    const sourceDurationSeconds =
      sound?.sound_duration === undefined || sound.sound_duration === null
        ? 0
        : Number(sound.sound_duration) / 1000;

    if (!Number.isFinite(apiSoundId) || !Number.isFinite(metadataTag)) {
      return {
        ...fallbackDetection,
        reason: "101soundboards metadata did not include skip fields",
      };
    }

    const trimStartSeconds = decodeSoundboardsIntroSeconds(
      apiSoundId,
      metadataTag,
    );

    if (trimStartSeconds <= 0) {
      return {
        ...fallbackDetection,
        reason: "101soundboards metadata skip is zero",
      };
    }

    const durationSeconds = Math.max(
      wavv.durationSeconds,
      Number.isFinite(sourceDurationSeconds) ? sourceDurationSeconds : 0,
    );

    if (durationSeconds - trimStartSeconds < 0.25) {
      return {
        ...fallbackDetection,
        reason: "101soundboards metadata trim would leave too little audio",
      };
    }

    return {
      shouldTrim: true,
      confidence: 1,
      trimStartSeconds,
      thresholdDb: fallbackDetection.thresholdDb,
      segments: fallbackDetection.segments,
      reason: "101soundboards source skip metadata",
      source: "source-metadata",
    };
  } catch (error) {
    return {
      ...fallbackDetection,
      reason: `101soundboards metadata fetch failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

function parseSoundboardsSoundId(sourceUrl: string | null) {
  if (!sourceUrl) return null;

  const match = sourceUrl.match(/\/sounds\/(\d+)(?:-|$|\/|\?)/);
  return match ? Number(match[1]) : null;
}

function decodeSoundboardsIntroSeconds(soundId: number, metadataTag: number) {
  const offsets = [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2];
  const count = offsets.length;
  const tagIndex = modulo(metadataTag, count);
  const soundIndex = modulo(soundId, count);
  const offsetIndex = modulo(tagIndex - count - soundIndex, count);

  return offsets[offsetIndex] ?? 0;
}

function fingerprintIntroTone(pcm: Buffer, segment: Segment) {
  const startSample = Math.max(
    0,
    Math.floor(segment.startSeconds * sampleRate),
  );
  const endSample = Math.min(
    Math.floor(pcm.length / 2),
    Math.ceil(segment.endSeconds * sampleRate),
  );
  const totalSamples = Math.max(1, endSample - startSample);
  const bins = 18;
  const binValues: number[] = [];
  const zeroCrossings: number[] = [];

  for (let bin = 0; bin < bins; bin += 1) {
    const binStart = startSample + Math.floor((totalSamples * bin) / bins);
    const binEnd = startSample + Math.floor((totalSamples * (bin + 1)) / bins);
    let absSum = 0;
    let crossings = 0;
    let previous = 0;
    let count = 0;

    for (let sample = binStart; sample < binEnd; sample += 1) {
      const value = pcm.readInt16LE(sample * 2) / 32768;
      absSum += Math.abs(value);

      if (count > 0 && Math.sign(value) !== Math.sign(previous)) {
        crossings += 1;
      }

      previous = value;
      count += 1;
    }

    binValues.push(absSum / Math.max(1, count));
    zeroCrossings.push(crossings / Math.max(1, count));
  }

  const peak = Math.max(...binValues, 1e-8);
  const envelope = binValues
    .map((value) => Math.min(3, Math.round((value / peak) * 3)).toString(4))
    .join("");
  const zeroCrossingShape = zeroCrossings
    .map((value) => Math.min(3, Math.floor(value * 220)).toString(4))
    .join("");
  const durationBucket = Math.round(segment.durationSeconds * 20);

  return `${durationBucket}:${envelope}:${zeroCrossingShape}`;
}

function compactSegments(
  frames: Array<{
    startSeconds: number;
    endSeconds: number;
    db: number;
    peakDb: number;
  }>,
  active: boolean[],
) {
  const raw: Segment[] = [];

  for (const [index, frame] of frames.entries()) {
    const type = active[index] ? "sound" : "silence";
    const previous = raw.at(-1);

    if (previous?.type === type) {
      previous.endSeconds = frame.endSeconds;
      previous.durationSeconds = previous.endSeconds - previous.startSeconds;
      previous.peakDb = Math.max(previous.peakDb, frame.peakDb);
      continue;
    }

    raw.push({
      type,
      startSeconds: frame.startSeconds,
      endSeconds: frame.endSeconds,
      durationSeconds: frame.endSeconds - frame.startSeconds,
      peakDb: frame.peakDb,
    });
  }

  const mergedGaps = mergeShortSegments(raw, "silence", 0.06);
  return mergeShortSegments(mergedGaps, "sound", 0.04).map((segment) => ({
    ...segment,
    startSeconds: roundTime(segment.startSeconds),
    endSeconds: roundTime(segment.endSeconds),
    durationSeconds: roundTime(segment.durationSeconds),
    peakDb: Math.round(segment.peakDb * 10) / 10,
  }));
}

function mergeShortSegments(
  segments: Segment[],
  type: Segment["type"],
  maxDurationSeconds: number,
) {
  const output: Segment[] = [];

  for (const segment of segments) {
    if (
      segment.type === type &&
      segment.durationSeconds <= maxDurationSeconds &&
      output.length > 0 &&
      segments[segments.indexOf(segment) + 1]
    ) {
      const previous = output.at(-1);
      const next = segments[segments.indexOf(segment) + 1];

      if (previous && previous.type === next.type) {
        previous.endSeconds = next.endSeconds;
        previous.durationSeconds = previous.endSeconds - previous.startSeconds;
        previous.peakDb = Math.max(previous.peakDb, next.peakDb);
        segments[segments.indexOf(segment) + 1] = previous;
        continue;
      }
    }

    if (output.at(-1) !== segment) {
      output.push({ ...segment });
    }
  }

  return output.filter((segment, index) => segment !== output[index - 1]);
}

async function trimAudio(input: {
  inputPath: string;
  outputPath: string;
  trimStartSeconds: number;
}) {
  await execFileAsync("ffmpeg", [
    "-hide_banner",
    "-nostats",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    input.trimStartSeconds.toFixed(3),
    "-i",
    input.inputPath,
    "-vn",
    "-ac",
    "2",
    "-ar",
    "44100",
    "-af",
    "aresample=async=1:first_pts=0",
    "-codec:a",
    "libmp3lame",
    "-q:a",
    "2",
    input.outputPath,
  ]);
}

async function probeDuration(inputPath: string) {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    inputPath,
  ]);

  const duration = Number(stdout.trim());

  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("Could not probe cleaned audio duration.");
  }

  return duration;
}

function noTrim(
  reason: string,
  segments: Segment[],
  thresholdDb: number,
): Detection {
  return {
    shouldTrim: false,
    confidence: 0,
    trimStartSeconds: 0,
    thresholdDb,
    segments,
    reason,
  };
}

function baseResult(
  wavv: WavvForCleanup,
  action: Result["action"],
  reason: string,
): Result {
  return {
    id: wavv.id,
    slug: wavv.slug,
    title: wavv.title,
    sourceName: wavv.sourceName,
    durationSeconds: wavv.durationSeconds,
    action,
    reason,
    audioKey: wavv.audioKey,
    sourceUrl: wavv.sourceUrl,
  };
}

function summarizeResults(results: Result[]) {
  return results.reduce<Record<string, number>>((summary, result) => {
    summary[result.action] = (summary[result.action] ?? 0) + 1;
    return summary;
  }, {});
}

function buildTemplateStats(results: Result[]) {
  const stats = new Map<
    string,
    { matches: number; boards: Set<string>; examples: string[] }
  >();

  for (const result of results) {
    if (result.action !== "would-clean" || !result.templateKey) continue;

    const existing = stats.get(result.templateKey) ?? {
      matches: 0,
      boards: new Set<string>(),
      examples: [],
    };
    existing.matches += 1;

    if (result.sourceName) {
      existing.boards.add(result.sourceName);
    }

    if (existing.examples.length < 5) {
      existing.examples.push(result.slug);
    }

    stats.set(result.templateKey, existing);
  }

  return stats;
}

function filterResultByTemplate(
  result: Result,
  stats: Map<string, { matches: number; boards: Set<string> }>,
  allowedTemplateKeys: Set<string>,
): Result {
  if (result.action !== "would-clean" || !result.templateKey) {
    return result;
  }

  const templateStats = stats.get(result.templateKey);
  const templateMatches = templateStats?.matches ?? 0;
  const templateBoards = templateStats?.boards.size ?? 0;

  if (!allowedTemplateKeys.has(result.templateKey)) {
    return {
      ...result,
      action: "skipped",
      reason: `uncommon intro fingerprint cluster (${templateMatches} matches / ${templateBoards} boards)`,
      templateMatches,
      templateBoards,
    };
  }

  return {
    ...result,
    templateMatches,
    templateBoards,
  };
}

function logProgress(
  phase: string,
  wavv: WavvForCleanup,
  result: Result,
  index: number,
  total: number,
  options: Options,
) {
  const shouldLog =
    options.verbose ||
    total <= 200 ||
    index === total - 1 ||
    (index + 1) % 100 === 0;

  if (!shouldLog) return;

  const label = `${index + 1}/${total}`;
  console.log(
    `${phase} ${label} ${wavv.slug}: ${result.action} ${result.reason}${
      result.trimStartSeconds !== undefined
        ? ` trim=${result.trimStartSeconds.toFixed(3)}s`
        : ""
    }`,
  );
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  callback: (item: T, index: number) => Promise<R>,
) {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await callback(items[index], index);
      }
    }),
  );

  return results;
}

function parseArgs(args: string[]): Options {
  const parsed: Record<string, string | boolean> = {};

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (!arg.startsWith("--")) continue;

    const [key, value] = arg.slice(2).split("=", 2);

    if (value !== undefined) {
      parsed[key] = value;
      continue;
    }

    const next = args[index + 1];

    if (next && !next.startsWith("--")) {
      parsed[key] = next;
      index += 1;
      continue;
    }

    parsed[key] = true;
  }

  return {
    apply: Boolean(parsed.apply),
    force: Boolean(parsed.force),
    limit:
      parsed.limit === undefined
        ? Number.POSITIVE_INFINITY
        : Math.max(0, Number(parsed.limit) || 0),
    offset:
      parsed.offset === undefined ? 0 : Math.max(0, Number(parsed.offset) || 0),
    concurrency:
      parsed.concurrency === undefined
        ? defaultConcurrency
        : Math.max(1, Number(parsed.concurrency) || defaultConcurrency),
    minTemplateMatches:
      parsed.minTemplateMatches === undefined
        ? parsed.slug || parsed.id
          ? 1
          : 12
        : Math.max(1, Number(parsed.minTemplateMatches) || 12),
    minTemplateBoards:
      parsed.minTemplateBoards === undefined
        ? parsed.slug || parsed.id
          ? 1
          : 3
        : Math.max(1, Number(parsed.minTemplateBoards) || 3),
    verbose: Boolean(parsed.verbose),
    slug: typeof parsed.slug === "string" ? parsed.slug : undefined,
    id: typeof parsed.id === "string" ? parsed.id : undefined,
    sourceName:
      typeof parsed.sourceName === "string" ? parsed.sourceName : undefined,
  };
}

function sha256(input: Uint8Array) {
  return createHash("sha256").update(input).digest("hex");
}

function amplitudeToDb(amplitude: number) {
  return 20 * Math.log10(Math.max(amplitude, 1e-8));
}

function percentile(values: number[], percentileValue: number) {
  const index = Math.min(
    values.length - 1,
    Math.max(0, Math.floor((values.length - 1) * percentileValue)),
  );
  return values[index] ?? -96;
}

function roundTime(value: number) {
  return Math.round(value * 1000) / 1000;
}

function roundDuration(value: number) {
  return Math.round(value * 10) / 10;
}

function modulo(value: number, divisor: number) {
  return ((value % divisor) + divisor) % divisor;
}

function dropVercelSensitivePlaceholders() {
  for (const key of Object.keys(process.env)) {
    if (process.env[key] === "[SENSITIVE]") {
      delete process.env[key];
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
