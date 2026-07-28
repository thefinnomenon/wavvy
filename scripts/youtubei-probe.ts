import { spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Innertube } from "youtubei.js";
import { ProxyAgent, fetch as undiciFetch } from "undici";

type ProbeArgs = {
  url: string;
  outDir: string;
  maxMb: number;
  keepMedia: boolean;
  proxyUrl?: string;
};

const defaultUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const youtubeClients = ["ANDROID", "MWEB"] as const;

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const videoId = youtubeVideoId(args.url);
  const outputDir = path.resolve(args.outDir);
  const mediaPath = path.join(outputDir, `${videoId}.mp4`);
  const reportPath = path.join(outputDir, `${videoId}.json`);
  const startedAt = Date.now();
  const hosts = new Map<string, number>();
  const proxyAgent = args.proxyUrl ? new ProxyAgent(args.proxyUrl) : null;
  const fetchForYoutube = proxyAgent
    ? async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = urlForInput(input);

        if (url) {
          hosts.set(url.hostname, (hosts.get(url.hostname) ?? 0) + 1);
        }

        const normalized = fetchInput(input, init);

        return undiciFetch(normalized.url, {
          ...normalized.init,
          dispatcher: proxyAgent,
        } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;
      }
    : undefined;

  await mkdir(outputDir, { recursive: true });

  const yt = fetchForYoutube
    ? await Innertube.create({ fetch: fetchForYoutube })
    : await Innertube.create();
  const selected = await getProgressiveVideoInfo(yt, videoId);
  const { info, format, client } = selected;

  if (!format.has_audio || !format.has_video) {
    throw new Error("YouTube.js selected a stream without audio and video.");
  }

  const stream = await info.download({
    quality: "360p",
    type: "video+audio",
    format: "mp4",
  });
  const bytes = await writeReadableStreamToFile({
    stream,
    filePath: mediaPath,
    maxBytes: args.maxMb * 1024 * 1024,
  });
  const ffprobe = ffprobeFile(mediaPath);
  const hasAudio = ffprobe.streams.some(
    (stream) => stream.codec_type === "audio",
  );
  const hasVideo = ffprobe.streams.some(
    (stream) => stream.codec_type === "video",
  );
  const report = {
    videoId,
    title: info.basic_info.title,
    durationSeconds: info.basic_info.duration,
    elapsedMs: Date.now() - startedAt,
    proxy: proxyAgent ? "configured" : "none",
    client,
    selectedFormat: {
      itag: format.itag,
      mimeType: format.mime_type,
      qualityLabel: format.quality_label,
      hasAudio: format.has_audio,
      hasVideo: format.has_video,
      contentLength: format.content_length,
    },
    download: {
      path: args.keepMedia ? mediaPath : undefined,
      bytes,
      hasAudio,
      hasVideo,
      streams: ffprobe.streams.map((stream) => ({
        codecType: stream.codec_type,
        codecName: stream.codec_name,
        width: stream.width,
        height: stream.height,
        duration: stream.duration,
      })),
    },
    requestHosts: Object.fromEntries([...hosts.entries()].sort()),
  };

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  if (!args.keepMedia) {
    await rm(mediaPath, { force: true });
  }

  console.log(JSON.stringify(report, null, 2));

  if (!hasAudio || !hasVideo) {
    throw new Error("Downloaded file did not contain both audio and video.");
  }
}

async function getProgressiveVideoInfo(
  yt: Awaited<ReturnType<typeof Innertube.create>>,
  videoId: string,
) {
  const errors: string[] = [];

  for (const client of youtubeClients) {
    try {
      const info = await yt.getInfo(videoId, { client });
      const format = info.chooseFormat({
        quality: "360p",
        type: "video+audio",
        format: "mp4",
      });

      if (format.has_audio && format.has_video) {
        return { info, format, client };
      }

      errors.push(`${client}: selected format did not include audio and video`);
    } catch (error) {
      errors.push(
        `${client}: ${error instanceof Error ? error.message : "failed"}`,
      );
    }
  }

  throw new Error(
    `No progressive YouTube stream with audio was found. ${errors.join(" ")}`,
  );
}

function parseArgs(argv: string[]): ProbeArgs {
  let url = process.env.YOUTUBEI_TEST_URL || defaultUrl;
  let outDir = "tmp/youtubei";
  let maxMb = 75;
  let keepMedia = true;
  let proxyUrl = process.env.YOUTUBEI_PROXY_URL || undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--url" && next) {
      url = next;
      index += 1;
      continue;
    }

    if (arg === "--out-dir" && next) {
      outDir = next;
      index += 1;
      continue;
    }

    if (arg === "--max-mb" && next) {
      maxMb = Number(next);
      index += 1;
      continue;
    }

    if (arg === "--proxy-url" && next) {
      proxyUrl = next;
      index += 1;
      continue;
    }

    if (arg === "--discard-media") {
      keepMedia = false;
      continue;
    }

    if (arg === "--help") {
      console.log(
        [
          "Usage: npm run probe:youtubei -- [options]",
          "",
          "Options:",
          "  --url <youtube-url-or-id>       YouTube URL or video id",
          "  --proxy-url <proxy-url>         HTTP(S) proxy URL, or use YOUTUBEI_PROXY_URL",
          "  --out-dir <dir>                 Output directory, default tmp/youtubei",
          "  --max-mb <number>               Abort if download exceeds this size, default 75",
          "  --discard-media                 Delete downloaded media after ffprobe",
        ].join("\n"),
      );
      process.exit(0);
    }
  }

  if (!Number.isFinite(maxMb) || maxMb <= 0) {
    throw new Error("--max-mb must be a positive number.");
  }

  return {
    url,
    outDir,
    maxMb,
    keepMedia,
    ...(proxyUrl ? { proxyUrl } : {}),
  };
}

function youtubeVideoId(input: string) {
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return input;
  }

  const url = new URL(input);

  if (url.hostname.includes("youtu.be")) {
    return url.pathname.split("/").filter(Boolean)[0] ?? "";
  }

  if (url.pathname.startsWith("/shorts/")) {
    return url.pathname.split("/").filter(Boolean)[1] ?? "";
  }

  const id = url.searchParams.get("v");

  if (!id) {
    throw new Error("Could not detect a YouTube video id.");
  }

  return id;
}

async function writeReadableStreamToFile(input: {
  stream: ReadableStream<Uint8Array>;
  filePath: string;
  maxBytes: number;
}) {
  const writer = createWriteStream(input.filePath);
  let bytes = 0;

  try {
    const reader = input.stream.getReader();

    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      const chunk = value;

      bytes += chunk.byteLength;

      if (bytes > input.maxBytes) {
        await reader.cancel();
        throw new Error(
          `YouTube.js download exceeded ${Math.round(
            input.maxBytes / 1024 / 1024,
          )} MB.`,
        );
      }

      if (!writer.write(Buffer.from(chunk))) {
        await new Promise<void>((resolve) => writer.once("drain", resolve));
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      writer.end((error?: Error | null) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }

  return bytes;
}

function ffprobeFile(filePath: string) {
  const result = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_streams", "-of", "json", filePath],
    {
      encoding: "utf8",
      timeout: 15_000,
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(result.stderr || "ffprobe failed.");
  }

  return JSON.parse(result.stdout || '{"streams":[]}') as {
    streams: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      duration?: string;
    }>;
  };
}

function urlForInput(input: RequestInfo | URL) {
  if (input instanceof URL) {
    return input;
  }

  if (typeof input === "string") {
    return new URL(input);
  }

  if ("url" in input) {
    return new URL(input.url);
  }

  return null;
}

function fetchInput(input: RequestInfo | URL, init?: RequestInit) {
  if (input instanceof URL || typeof input === "string") {
    return {
      url: input,
      init,
    };
  }

  return {
    url: input.url,
    init: {
      method: input.method,
      headers: input.headers,
      body: input.body,
      redirect: input.redirect,
      ...init,
    },
  };
}
