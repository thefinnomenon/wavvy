import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { config as loadDotenv } from "dotenv";

import {
  detectMediaProvider,
  type MediaProvider,
} from "@/lib/media/source-adapters";

type BenchmarkProvider = Extract<
  MediaProvider,
  "youtube" | "tiktok" | "instagram" | "facebook" | "twitter"
>;

type Candidate = {
  id: string;
  name: string;
  host: string;
  auth?: "rapidapi" | "x-api-key";
  apiKeyEnv?: string;
  rapidApiUrl?: string;
  enabled?: boolean;
  method?: "GET" | "POST";
  endpoint?: string;
  endpointByProvider?: Partial<Record<BenchmarkProvider, string>>;
  request?: "json" | "form" | "query";
  urlParam?: string | null;
  urlParamByProvider?: Partial<Record<BenchmarkProvider, string | null>>;
  urlValue?: string;
  urlValueByProvider?: Partial<Record<BenchmarkProvider, string>>;
  fields?: Record<string, string>;
  fieldsByProvider?: Partial<Record<BenchmarkProvider, Record<string, string>>>;
  supportedProviders?: BenchmarkProvider[];
  notes?: string;
};

type Sample = {
  id: string;
  provider?: BenchmarkProvider;
  url: string;
  notes?: string;
};

type BenchmarkConfig = {
  candidates: Candidate[];
  samples: Sample[];
};

type CandidateResult = {
  candidateId: string;
  candidateName: string;
  sampleId: string;
  provider: BenchmarkProvider;
  ok: boolean;
  status?: number;
  elapsedMs: number;
  mediaUrl?: string;
  mediaUrlStatus?: number;
  mediaUrlContentType?: string;
  mediaUrlAcceptRanges?: string;
  serverFetchable?: boolean;
  browserCorsAllowed?: boolean;
  error?: string;
};

const defaultConfigPath = path.resolve(
  process.cwd(),
  "test/fixtures/rapidapi-downloader-bench.example.json",
);

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

async function main() {
  loadDotEnv();

  const configPath = path.resolve(
    process.cwd(),
    process.env.RAPIDAPI_BENCH_CONFIG ?? defaultConfigPath,
  );
  const config = JSON.parse(
    await readFile(configPath, "utf8"),
  ) as BenchmarkConfig;
  const candidateFilter = parseCsv(process.env.RAPIDAPI_BENCH_CANDIDATES);
  const providerFilter = parseCsv(process.env.RAPIDAPI_BENCH_PROVIDERS);
  const samplesPerProvider = Number(
    process.env.RAPIDAPI_BENCH_SAMPLES_PER_PROVIDER,
  );
  const enabledCandidates = config.candidates.filter(
    (candidate) =>
      (!candidateFilter.length
        ? candidate.enabled !== false
        : candidateFilter.includes(candidate.id)),
  );
  const samples = config.samples
    .filter((sample) => isHttpUrl(sample.url))
    .map((sample) => ({
      ...sample,
      provider: sample.provider ?? providerForUrl(sample.url),
    }))
    .filter((sample): sample is Sample & { provider: BenchmarkProvider } =>
      Boolean(sample.provider),
    )
    .filter(
      (sample) =>
        !providerFilter.length || providerFilter.includes(sample.provider),
    );
  const limitedSamples =
    Number.isFinite(samplesPerProvider) && samplesPerProvider > 0
      ? limitSamplesPerProvider(samples, samplesPerProvider)
      : samples;

  if (!enabledCandidates.length) {
    throw new Error("No enabled RapidAPI candidates found.");
  }

  if (!limitedSamples.length) {
    throw new Error("No benchmark samples found.");
  }

  const results: CandidateResult[] = [];

  for (const candidate of enabledCandidates) {
    for (const sample of limitedSamples) {
      if (
        candidate.supportedProviders &&
        !candidate.supportedProviders.includes(sample.provider)
      ) {
        continue;
      }

      const result = await runCandidateSample({
        candidate,
        sample,
      });

      results.push(result);
      console.log(formatResult(result));
    }
  }

  const outputPath = path.resolve(
    process.cwd(),
    process.env.RAPIDAPI_BENCH_OUTPUT ??
      `tmp/rapidapi-downloader-bench-${new Date()
        .toISOString()
        .replace(/[:.]/g, "-")}.json`,
  );

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(
    outputPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        configPath,
        summary: summarizeResults(results),
        results,
      },
      null,
      2,
    ),
  );

  console.log(`\nWrote ${outputPath}`);
  printSummary(results);
}

async function runCandidateSample(input: {
  candidate: Candidate;
  sample: Sample & { provider: BenchmarkProvider };
}): Promise<CandidateResult> {
  const startedAt = performance.now();

  try {
    const request = buildRequest(input);
    const authHeaders = buildAuthHeaders(input.candidate);
    const response = await fetch(request.url, {
      method: request.method,
      headers: {
        ...authHeaders,
        ...request.headers,
      },
      body: request.body,
    });
    const text = await response.text();
    const elapsedMs = Math.round(performance.now() - startedAt);

    if (!response.ok) {
      return {
        candidateId: input.candidate.id,
        candidateName: input.candidate.name,
        sampleId: input.sample.id,
        provider: input.sample.provider,
        ok: false,
        status: response.status,
        elapsedMs,
        error: compact(text),
      };
    }

    const payload = parseJson(text);
    const mediaUrl = bestMediaUrl(payload);
    const mediaProbe = mediaUrl ? await probeMediaUrl(mediaUrl) : undefined;

    return {
      candidateId: input.candidate.id,
      candidateName: input.candidate.name,
      sampleId: input.sample.id,
      provider: input.sample.provider,
      ok: Boolean(mediaUrl),
      status: response.status,
      elapsedMs,
      mediaUrl,
      mediaUrlStatus: mediaProbe?.status,
      mediaUrlContentType: mediaProbe?.contentType,
      mediaUrlAcceptRanges: mediaProbe?.acceptRanges,
      serverFetchable: mediaProbe?.serverFetchable,
      browserCorsAllowed: mediaProbe?.browserCorsAllowed,
      ...(mediaUrl ? {} : { error: "No media URL found in response." }),
    };
  } catch (error) {
    return {
      candidateId: input.candidate.id,
      candidateName: input.candidate.name,
      sampleId: input.sample.id,
      provider: input.sample.provider,
      ok: false,
      elapsedMs: Math.round(performance.now() - startedAt),
      error: error instanceof Error ? error.message : "Unknown failure.",
    };
  }
}

function buildRequest(input: {
  candidate: Candidate;
  sample: Sample & { provider: BenchmarkProvider };
}): {
  method: "GET" | "POST";
  url: URL;
  headers: Record<string, string>;
  body?: BodyInit;
} {
  const method = input.candidate.method ?? "POST";
  const requestType = input.candidate.request ?? "form";
  const endpoint =
    input.candidate.endpointByProvider?.[input.sample.provider] ??
    input.candidate.endpoint ??
    "/";
  const url = new URL(
    template(endpoint, input.sample),
    `https://${input.candidate.host}`,
  );
  const fields = {
    ...(input.candidate.fields ?? {}),
    ...(input.candidate.fieldsByProvider?.[input.sample.provider] ?? {}),
  };
  const urlParam =
    input.candidate.urlParamByProvider?.[input.sample.provider] ??
    input.candidate.urlParam ??
    "url";
  const urlValue = template(
    input.candidate.urlValueByProvider?.[input.sample.provider] ??
      input.candidate.urlValue ??
      "{url}",
    input.sample,
  );

  if (requestType === "query" || method === "GET") {
    if (urlParam) {
      url.searchParams.set(urlParam, urlValue);
    }

    for (const [key, value] of Object.entries(fields)) {
      url.searchParams.set(key, template(value, input.sample));
    }

    return {
      method,
      url,
      headers: {},
      body: undefined,
    };
  }

  const bodyFields = {
    ...(urlParam ? { [urlParam]: urlValue } : {}),
    ...Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        template(value, input.sample),
      ]),
    ),
  };

  if (requestType === "json") {
    return {
      method,
      url,
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify(bodyFields),
    };
  }

  return {
    method,
    url,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(bodyFields),
  };
}

function buildAuthHeaders(candidate: Candidate): Record<string, string> {
  const auth = candidate.auth ?? "rapidapi";

  if (auth === "x-api-key") {
    return {
      "x-api-key": requireEnv(candidate.apiKeyEnv ?? "SAVERAPI_KEY"),
    };
  }

  return {
    "x-rapidapi-key": requireEnv(candidate.apiKeyEnv ?? "RAPIDAPI_KEY"),
    "x-rapidapi-host": candidate.host,
  };
}

async function probeMediaUrl(mediaUrl: string) {
  try {
    const response = await fetch(mediaUrl, {
      method: "GET",
      headers: {
        range: "bytes=0-0",
      },
    });

    return {
      status: response.status,
      contentType: response.headers.get("content-type") ?? undefined,
      acceptRanges: response.headers.get("accept-ranges") ?? undefined,
      serverFetchable: response.ok || response.status === 206,
      browserCorsAllowed: allowsBrowserFetch(response.headers),
    };
  } catch {
    return {
      serverFetchable: false,
      browserCorsAllowed: false,
    };
  }
}

function allowsBrowserFetch(headers: Headers) {
  const allowOrigin = headers.get("access-control-allow-origin");

  return Boolean(
    allowOrigin && (allowOrigin === "*" || allowOrigin.length > 0),
  );
}

function summarizeResults(results: CandidateResult[]) {
  const byCandidate = new Map<string, CandidateResult[]>();

  for (const result of results) {
    byCandidate.set(result.candidateId, [
      ...(byCandidate.get(result.candidateId) ?? []),
      result,
    ]);
  }

  return [...byCandidate.entries()].map(([candidateId, candidateResults]) => {
    const successes = candidateResults.filter((result) => result.ok);
    const serverFetches = successes.filter(
      (result) => result.serverFetchable === true,
    );
    const browserFetches = successes.filter(
      (result) => result.browserCorsAllowed === true,
    );

    return {
      candidateId,
      candidateName: candidateResults[0]?.candidateName ?? candidateId,
      total: candidateResults.length,
      success: successes.length,
      serverFetchable: serverFetches.length,
      browserCorsAllowed: browserFetches.length,
      averageMs: Math.round(
        candidateResults.reduce((sum, result) => sum + result.elapsedMs, 0) /
          candidateResults.length,
      ),
      successRate: successes.length / candidateResults.length,
      serverFetchableRate: serverFetches.length / candidateResults.length,
      browserCorsAllowedRate: browserFetches.length / candidateResults.length,
    };
  });
}

function printSummary(results: CandidateResult[]) {
  const summary = summarizeResults(results).sort(
    (a, b) =>
      b.successRate - a.successRate ||
      b.serverFetchableRate - a.serverFetchableRate ||
      b.browserCorsAllowedRate - a.browserCorsAllowedRate ||
      a.averageMs - b.averageMs,
  );

  console.log("\nSummary");
  for (const item of summary) {
    console.log(
      `${item.candidateName}: ${item.success}/${item.total} resolved, ${item.serverFetchable}/${item.total} server-fetchable, ${item.browserCorsAllowed}/${item.total} CORS-allowed, avg ${item.averageMs}ms`,
    );
  }
}

function formatResult(result: CandidateResult) {
  const status = result.ok ? "ok" : "fail";
  const server =
    result.serverFetchable === undefined
      ? ""
      : result.serverFetchable
        ? " server-fetch"
        : " server-block";
  const cors =
    result.browserCorsAllowed === undefined
      ? ""
      : result.browserCorsAllowed
        ? " cors"
        : " no-cors";

  return `${status}${server}${cors} ${result.elapsedMs}ms ${result.candidateId} ${result.provider}/${result.sampleId}${
    result.error ? ` ${result.error}` : ""
  }`;
}

function bestMediaUrl(payload: unknown) {
  const candidates = collectUrlCandidates(payload)
    .filter((candidate) => isProbablyMediaUrl(candidate.url))
    .sort((a, b) => scoreUrlCandidate(b) - scoreUrlCandidate(a));

  return candidates[0]?.url;
}

function collectUrlCandidates(
  value: unknown,
  pathParts: string[] = [],
  output: Array<{ url: string; path: string }> = [],
) {
  if (!value) {
    return output;
  }

  if (typeof value === "string") {
    if (isHttpUrl(value)) {
      output.push({
        url: value,
        path: pathParts.join("."),
      });
    }

    return output;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectUrlCandidates(item, [...pathParts, String(index)], output),
    );
    return output;
  }

  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectUrlCandidates(child, [...pathParts, key], output);
    }
  }

  return output;
}

function scoreUrlCandidate(candidate: { url: string; path: string }) {
  let score = 0;
  const haystack = `${candidate.path} ${candidate.url}`.toLowerCase();

  if (haystack.includes(".mp4")) score += 40;
  if (haystack.includes("video")) score += 20;
  if (haystack.includes("download")) score += 15;
  if (haystack.includes("render")) score += 10;
  if (haystack.includes("format")) score += 8;
  if (haystack.includes("thumbnail")) score -= 35;
  if (haystack.includes("image")) score -= 25;
  if (haystack.includes(".jpg") || haystack.includes(".webp")) score -= 30;
  if (haystack.includes("audio")) score -= 10;

  return score;
}

function isProbablyMediaUrl(url: string) {
  if (!isHttpUrl(url)) {
    return false;
  }

  const lower = url.toLowerCase();

  if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/.test(lower)) {
    return false;
  }

  return (
    /\.(mp4|mov|webm|m4v|m3u8)(\?|$)/.test(lower) ||
    lower.includes("video") ||
    lower.includes("download") ||
    lower.includes("render")
  );
}

function parseJson(text: string) {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Response was not JSON: ${compact(text)}`);
  }
}

function template(
  value: string,
  sample: Sample & { provider: BenchmarkProvider },
) {
  return value
    .replaceAll("{url}", sample.url)
    .replaceAll("{videoId}", youtubeVideoId(sample.url))
    .replaceAll("{shortcode}", instagramShortcode(sample.url));
}

function providerForUrl(url: string): BenchmarkProvider | null {
  const provider = detectMediaProvider(url);

  return ["youtube", "tiktok", "instagram", "facebook", "twitter"].includes(
    provider,
  )
    ? (provider as BenchmarkProvider)
    : null;
}

function youtubeVideoId(sourceUrl: string) {
  const url = new URL(sourceUrl);

  if (url.hostname.includes("youtu.be")) {
    return url.pathname.split("/").filter(Boolean)[0] ?? "";
  }

  if (url.pathname.startsWith("/shorts/")) {
    return url.pathname.split("/").filter(Boolean)[1] ?? "";
  }

  return url.searchParams.get("v") ?? "";
}

function instagramShortcode(sourceUrl: string) {
  const url = new URL(sourceUrl);
  const parts = url.pathname.split("/").filter(Boolean);
  const markerIndex = parts.findIndex((part) =>
    ["p", "reel", "reels", "tv"].includes(part),
  );

  return markerIndex >= 0 ? (parts[markerIndex + 1] ?? "") : (parts[0] ?? "");
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function compact(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 300);
}

function loadDotEnv() {
  for (const envPath of [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env"),
  ]) {
    if (existsSync(envPath)) {
      loadDotenv({ path: envPath, override: false });
    }
  }
}

function requireEnv(name: string) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required.`);
  }

  return value;
}

function parseCsv(value: string | undefined) {
  return (
    value
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) ?? []
  );
}

function limitSamplesPerProvider<
  TSample extends Sample & { provider: BenchmarkProvider },
>(samples: TSample[], limit: number) {
  const counts = new Map<BenchmarkProvider, number>();

  return samples.filter((sample) => {
    const count = counts.get(sample.provider) ?? 0;

    if (count >= limit) {
      return false;
    }

    counts.set(sample.provider, count + 1);
    return true;
  });
}
