import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { searchResultSchema } from "../lib/search/result-schema";
loadEnvConfig(process.cwd(), true);
assert(
  !(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  "Local E2E requires the development magic-link fallback; it must not send real email.",
);
const origin = process.env.WAVVY_E2E_ORIGIN ?? "http://localhost:3001";
assert(
  ["localhost", "127.0.0.1"].includes(new URL(origin).hostname),
  "E2E is restricted to localhost.",
);
assert(
  process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1"].includes(
      new URL(process.env.DATABASE_URL).hostname,
    ),
  "E2E requires a local database.",
);
const prisma = new PrismaClient();
const prefix = `wavvy-e2e-${randomUUID()}`;
const visitorId = randomUUID();
const sessionId = randomUUID();
const flowId = randomUUID();
let userId: string | undefined;
let submissionId: string | undefined;
let categoryId: string | undefined;
const keep = process.argv.includes("--keep-fixtures");
async function request(path: string, init: RequestInit = {}) {
  return fetch(`${origin}${path}`, {
    ...init,
    headers: { origin, ...init.headers },
    redirect: "manual",
  });
}
async function event(name: string, wavvId?: string, cookie?: string) {
  const body = {
    visitorId,
    sessionId,
    flowId,
    events: [
      {
        id: randomUUID(),
        name,
        path: "/create",
        ...(wavvId ? { wavvId } : {}),
      },
    ],
  };
  const response = await request("/api/analytics", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 204, `Analytics ${name}`);
  return body;
}
async function main() {
  const locked = await request("/admin");
  assert.equal(locked.status, 200);
  assert(!(await locked.text()).includes("Shares by user"));
  const blocked = await request("/api/uploads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(blocked.status, 401);
  const magicId = randomUUID();
  const login = await request("/api/auth/sign-in/magic-link", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: `${prefix}@example.test`,
      name: "Wavvy E2E",
      callbackURL: "/create",
      metadata: { developmentRequestId: magicId },
    }),
  });
  assert.equal(login.status, 200, "Local magic link sign-in");
  const linkResponse = await request(
    `/api/auth/dev-magic-link?requestId=${magicId}`,
  );
  const link = z
    .object({ url: z.string().url() })
    .parse(await linkResponse.json());
  assert.equal(new URL(link.url).origin, origin);
  const verified = await fetch(link.url, { redirect: "manual" });
  const cookie = verified.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  assert(cookie, "Sign-in must issue a session cookie");
  const sessionResponse = await request("/api/auth/get-session", {
    headers: { cookie },
  });
  const session = z
    .object({ user: z.object({ id: z.string() }) })
    .parse(await sessionResponse.json());
  userId = session.user.id;
  const category = await prisma.category.create({
    data: { slug: prefix, name: "E2E fixtures" },
  });
  categoryId = category.id;
  await prisma.wavv.createMany({
    data: Array.from({ length: 35 }, (_, i) => ({
      id: `${prefix}-${i}`,
      slug: `${prefix}-${i}`,
      title: `${prefix} Sound ${i}`,
      categoryId: category.id,
      uploaderId: userId,
      audioKey: "demo-reaction.mp3",
      durationSeconds: 1,
      status: "PUBLISHED" as const,
      publishedAt: new Date(),
    })),
  });
  const wavvId = `${prefix}-0`;
  const first = searchResultSchema.parse(
    await (await request(`/api/search?q=${prefix}&category=${prefix}`)).json(),
  );
  assert.equal(first.waves.length, 24);
  assert(first.nextCursor);
  const second = searchResultSchema.parse(
    await (
      await request(
        `/api/search?q=${prefix}&category=${prefix}&cursor=${first.nextCursor}`,
      )
    ).json(),
  );
  assert.equal(second.waves.length, 11);
  assert.equal(second.nextCursor, null);
  assert.equal(
    new Set([...first.waves, ...second.waves].map((w) => w.id)).size,
    35,
  );
  const invalid = await request("/api/search?q=" + "a".repeat(121));
  assert.equal(invalid.status, 400);
  const anonymous = await event("page_view");
  await request("/api/analytics", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(anonymous),
  });
  assert.equal(
    await prisma.analyticsEvent.count({
      where: { id: anonymous.events[0].id },
    }),
    1,
    "Retries must not double-count events",
  );
  await event("audio_play", wavvId, cookie);
  await event("share_clicked", wavvId, cookie);
  await event("share_handoff", wavvId, cookie);
  const share = await prisma.analyticsEvent.findFirstOrThrow({
    where: { visitorId, name: "share_clicked" },
    select: { userId: true, wavvId: true },
  });
  assert.equal(share.userId, userId);
  assert.equal(share.wavvId, wavvId);
  for (const extra of [
    { userId: "someone-else" },
    { events: [{ id: randomUUID(), name: "submission_queued", path: "/" }] },
  ]) {
    const rejected = await request("/api/analytics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...anonymous, ...extra }),
    });
    assert.equal(rejected.status, 400);
  }
  const cross = await request("/api/analytics", {
    method: "POST",
    headers: {
      origin: "https://other.example",
      "content-type": "application/json",
    },
    body: JSON.stringify(anonymous),
  });
  assert.equal(cross.status, 403);
  for (const name of [
    "create_started",
    "source_selected",
    "preview_ready",
    "trim_confirmed",
    "details_viewed",
    "submit_clicked",
  ])
    await event(name, undefined, cookie);
  const form = new FormData();
  form.set("title", `${prefix} Upload`);
  form.set("tags", "e2e");
  form.set(
    "mediaFile",
    new Blob(
      [
        await readFile(
          process.env.WAVVY_E2E_AUDIO_FILE ?? "public/media/demo-reaction.mp3",
        ),
      ],
      {
        type: "audio/mpeg",
      },
    ),
    "e2e.mp3",
  );
  const upload = await request("/api/uploads/local", {
    method: "POST",
    headers: {
      cookie,
      referer: `${origin}/create`,
      "x-wavvy-visitor-id": visitorId,
      "x-wavvy-session-id": sessionId,
      "x-wavvy-flow-id": flowId,
    },
    body: form,
  });
  assert.equal(upload.status, 200, "Local upload must queue");
  const result = z
    .object({ submissionId: z.string(), jobCount: z.number() })
    .parse(await upload.json());
  submissionId = result.submissionId;
  assert.equal(result.jobCount, 1);
  await new Promise<void>((resolve, reject) => {
    const worker = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "server/worker/cli.ts",
        `--submission-id=${submissionId}`,
      ],
      {
        env: { ...process.env, NODE_ENV: "development", WAVVY_WORKER: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    worker.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    worker.stderr.on("data", (chunk) => {
      output += String(chunk);
    });
    worker.on("error", reject);
    worker.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`Worker failed (${code}): ${output.slice(-800)}`)),
    );
  });
  const published = await prisma.submission.findUniqueOrThrow({
    where: { id: submissionId },
    select: {
      status: true,
      wavv: {
        select: { id: true, slug: true, transcript: true, audioKey: true },
      },
    },
  });
  assert.equal(published.status, "PUBLISHED");
  assert(
    published.wavv?.transcript,
    "Live OpenAI transcription must be stored",
  );
  assert.equal(
    await prisma.analyticsEvent.count({
      where: { id: `queued:${submissionId}`, userId, flowId },
    }),
    1,
    "Queued analytics must come from the server",
  );
  const mediaResponse = await request(`/media/${published.wavv.audioKey}`);
  assert.equal(mediaResponse.status, 200);
  assert((await mediaResponse.arrayBuffer()).byteLength > 0);
  const status = await request(`/api/submissions/${submissionId}/status`, {
    headers: { cookie },
  });
  assert.equal(status.status, 200);
  assert.equal(
    z.object({ state: z.string() }).parse(await status.json()).state,
    "completed",
  );
  const deniedStatus = await request(`/api/submissions/${submissionId}/status`);
  assert.equal(deniedStatus.status, 401);
  const adminCookie =
    "wavvy_admin_access=" +
    createHash("sha256")
      .update("wavvy-admin:" + (process.env.ADMIN_PASSWORD ?? "password"))
      .digest("hex");
  const dashboard = await request("/admin", {
    headers: { cookie: adminCookie },
  });
  assert.equal(dashboard.status, 200);
  const html = await dashboard.text();
  assert(html.includes("Browser handoffs") && html.includes(prefix));
  const filtered = await request(`/admin?user=${userId}`, {
    headers: { cookie: adminCookie },
  });
  assert.equal(filtered.status, 200);
  assert(
    (await filtered.text()).includes(
      "Showing activity recorded while signed in",
    ),
  );
  await mkdir(".local/e2e", { recursive: true });
  await writeFile(
    ".local/e2e/last-run.json",
    JSON.stringify(
      {
        prefix,
        visitorId,
        sessionId,
        flowId,
        userId,
        submissionId,
        categoryId,
        wavvId,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: local sign-in, 35-result pagination, event deduplication, user/sound attribution, input/origin protection, upload → queue → real OpenAI worker → published status, protected analytics and user filter.",
  );
  console.log(
    "Native share outcomes in this script are simulated; real mobile sharing needs a phone test.",
  );
}
async function run() {
  try {
    await main();
  } finally {
    if (!keep) {
      await prisma.analyticsEvent.deleteMany({ where: { visitorId } });
      if (userId) {
        const submissions = await prisma.submission.findMany({
          where: { userId },
          select: { id: true },
        });
        await prisma.processingJob.deleteMany({
          where: { submissionId: { in: submissions.map((item) => item.id) } },
        });
        for (const submission of submissions)
          for (const folder of ["uploads", "processed", "processing"])
            await rm(`.local/${folder}/${submission.id}`, {
              recursive: true,
              force: true,
            });
        await prisma.wavv.deleteMany({ where: { uploaderId: userId } });
        await prisma.user.deleteMany({ where: { id: userId } });
      }
      if (categoryId)
        await prisma.category.deleteMany({ where: { id: categoryId } });
    }
    await prisma.$disconnect();
  }
}
void run().catch((error) => {
  console.error(error instanceof Error ? error.message : "E2E failed");
  process.exitCode = 1;
});
