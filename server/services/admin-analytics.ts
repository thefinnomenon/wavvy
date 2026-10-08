import { Prisma } from "@prisma/client";
import { requirePrisma } from "@/lib/db/prisma";
import { hasAdminAccess } from "@/server/services/admin-access";

export function analyticsPeriod(value?: string) {
  return value === "7" || value === "90" ? Number(value) : 30;
}
export function funnelRows(stages: Array<{ label: string; count: number }>) {
  return stages.map((stage, index) => ({
    ...stage,
    dropOff: index ? Math.max(0, stages[index - 1].count - stage.count) : null,
    conversion:
      index && stages[index - 1].count
        ? Math.round((stage.count / stages[index - 1].count) * 100)
        : null,
  }));
}
export async function getAdminAnalytics(days: number, userId?: string) {
  if (!(await hasAdminAccess())) throw new Error("Admin access required.");
  const prisma = requirePrisma();
  const since = new Date(Date.now() - days * 86_400_000);
  const userFilter = userId
    ? Prisma.sql`AND event."userId" = ${userId}`
    : Prisma.empty;
  const submissionUserFilter = userId
    ? Prisma.sql`AND submission."userId" = ${userId}`
    : Prisma.empty;
  const where = Prisma.sql`event."createdAt" >= ${since} ${userFilter}`;
  const [
    metrics,
    sessions,
    flows,
    people,
    sounds,
    uploads,
    mediaRequests,
    shares,
  ] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        name: string;
        events: bigint;
        visitors: bigint;
        sessions: bigint;
      }>
    >(Prisma.sql`
      SELECT event.name, COUNT(*) AS events, COUNT(DISTINCT event."visitorId") AS visitors, COUNT(DISTINCT event."sessionId") AS sessions
      FROM "AnalyticsEvent" event WHERE ${where} GROUP BY event.name`),
    prisma.$queryRaw<
      Array<{
        visits: bigint;
        plays: bigint;
        shares: bigint;
        createClicks: bigint;
        createForms: bigint;
      }>
    >(Prisma.sql`
      WITH visits AS (SELECT "sessionId", MIN("createdAt") AS at FROM "AnalyticsEvent" event WHERE ${where} AND name = 'page_view' AND "sessionId" IS NOT NULL GROUP BY "sessionId"),
      plays AS (SELECT visits."sessionId", MIN(event."createdAt") AS at FROM visits JOIN "AnalyticsEvent" event ON event."sessionId" = visits."sessionId" WHERE ${where} AND event.name = 'audio_play' AND event."createdAt" >= visits.at GROUP BY visits."sessionId"),
      shares AS (SELECT plays."sessionId" FROM plays JOIN "AnalyticsEvent" event ON event."sessionId" = plays."sessionId" WHERE ${where} AND event.name = 'share_clicked' AND event."createdAt" >= plays.at GROUP BY plays."sessionId"),
      create_clicks AS (SELECT visits."sessionId", MIN(event."createdAt") AS at FROM visits JOIN "AnalyticsEvent" event ON event."sessionId" = visits."sessionId" WHERE ${where} AND event.name = 'create_clicked' AND event."createdAt" >= visits.at GROUP BY visits."sessionId"),
      create_forms AS (SELECT create_clicks."sessionId" FROM create_clicks JOIN "AnalyticsEvent" event ON event."sessionId" = create_clicks."sessionId" WHERE ${where} AND event.name = 'create_started' AND event."createdAt" >= create_clicks.at GROUP BY create_clicks."sessionId")
      SELECT (SELECT COUNT(*) FROM visits) AS visits, (SELECT COUNT(*) FROM plays) AS plays, (SELECT COUNT(*) FROM shares) AS shares, (SELECT COUNT(*) FROM create_clicks) AS "createClicks", (SELECT COUNT(*) FROM create_forms) AS "createForms"`),
    prisma.$queryRaw<
      Array<{
        started: bigint;
        selected: bigint;
        details: bigint;
        submitted: bigint;
        queued: bigint;
      }>
    >(Prisma.sql`
      WITH started AS (SELECT "flowId", MIN("createdAt") AS at FROM "AnalyticsEvent" event WHERE ${where} AND name = 'create_started' AND "flowId" IS NOT NULL GROUP BY "flowId"),
      selected AS (SELECT started."flowId", MIN(event."createdAt") AS at FROM started JOIN "AnalyticsEvent" event USING ("flowId") WHERE ${where} AND name = 'source_selected' AND event."createdAt" >= started.at GROUP BY started."flowId"),
      details AS (SELECT selected."flowId", MIN(event."createdAt") AS at FROM selected JOIN "AnalyticsEvent" event USING ("flowId") WHERE ${where} AND name = 'details_viewed' AND event."createdAt" >= selected.at GROUP BY selected."flowId"),
      submitted AS (SELECT details."flowId", MIN(event."createdAt") AS at FROM details JOIN "AnalyticsEvent" event USING ("flowId") WHERE ${where} AND name = 'submit_clicked' AND event."createdAt" >= details.at GROUP BY details."flowId"),
      queued AS (SELECT submitted."flowId" FROM submitted JOIN "AnalyticsEvent" event USING ("flowId") WHERE ${where} AND name = 'submission_queued' AND event."createdAt" >= submitted.at GROUP BY submitted."flowId")
      SELECT (SELECT COUNT(*) FROM started) AS started, (SELECT COUNT(*) FROM selected) AS selected, (SELECT COUNT(*) FROM details) AS details, (SELECT COUNT(*) FROM submitted) AS submitted, (SELECT COUNT(*) FROM queued) AS queued`),
    prisma.$queryRaw<
      Array<{
        userId: string | null;
        name: string;
        clicks: bigint;
        handoffs: bigint;
        canceled: bigint;
        failed: bigint;
      }>
    >(Prisma.sql`
      SELECT event."userId", COALESCE(MAX(person.name), 'Anonymous') AS name,
      COUNT(*) FILTER (WHERE event.name = 'share_clicked') AS clicks, COUNT(*) FILTER (WHERE event.name = 'share_handoff') AS handoffs,
      COUNT(*) FILTER (WHERE event.name = 'share_canceled') AS canceled, COUNT(*) FILTER (WHERE event.name = 'share_failed') AS failed
      FROM "AnalyticsEvent" event LEFT JOIN "User" person ON person.id = event."userId" WHERE ${where} AND event.name IN ('share_clicked','share_handoff','share_canceled','share_failed')
      GROUP BY event."userId" ORDER BY clicks DESC, event."userId" NULLS LAST LIMIT 20`),
    prisma.$queryRaw<
      Array<{
        wavvId: string | null;
        title: string;
        slug: string | null;
        clicks: bigint;
        handoffs: bigint;
      }>
    >(Prisma.sql`
      SELECT event."wavvId", COALESCE(MAX(wavv.title), 'Deleted Wavv') AS title, MAX(wavv.slug) AS slug,
      COUNT(*) FILTER (WHERE event.name = 'share_clicked') AS clicks, COUNT(*) FILTER (WHERE event.name = 'share_handoff') AS handoffs
      FROM "AnalyticsEvent" event LEFT JOIN "Wavv" wavv ON wavv.id = event."wavvId" WHERE ${where} AND event.name IN ('share_clicked','share_handoff')
      GROUP BY event."wavvId" ORDER BY clicks DESC, event."wavvId" LIMIT 20`),
    prisma.$queryRaw<
      Array<{ status: string; type: string; count: bigint }>
    >(Prisma.sql`
      SELECT submission.status::text, submission.type::text, COUNT(*) AS count FROM "Submission" submission
      WHERE submission."createdAt" >= ${since} ${submissionUserFilter} GROUP BY submission.status, submission.type`),
    prisma.$queryRaw<
      Array<{ source: string; host: string | null; requests: bigint }>
    >(Prisma.sql`
        SELECT metadata->>'source' AS source, metadata->>'referrerHost' AS host, COUNT(*) AS requests
        FROM "AnalyticsEvent" WHERE name = 'media_request' AND "createdAt" >= ${since}
        GROUP BY metadata->>'source', metadata->>'referrerHost'
        ORDER BY requests DESC, host NULLS LAST LIMIT 21
      `),
    prisma.analyticsEvent.findMany({
      where: {
        createdAt: { gte: since },
        name: {
          in: [
            "share_clicked",
            "share_handoff",
            "share_canceled",
            "share_failed",
          ],
        },
        ...(userId ? { userId } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        id: true,
        name: true,
        createdAt: true,
        user: { select: { id: true, name: true } },
        wavv: { select: { title: true, slug: true } },
      },
      relationLoadStrategy: "join",
    }),
  ]);
  const count = (name: string) =>
    Number(metrics.find((metric) => metric.name === name)?.events ?? 0);
  const visits = metrics.find((metric) => metric.name === "page_view");
  const engagement = sessions[0];
  const creation = flows[0];
  return {
    days,
    userId,
    since,
    shares,
    people,
    sounds,
    uploads,
    mediaRequests,
    cards: [
      { label: "Share clicks", count: count("share_clicked") },
      { label: "Visitors", count: Number(visits?.visitors ?? 0) },
      { label: "Visits", count: Number(visits?.sessions ?? 0) },
      { label: "Page views", count: count("page_view") },
      { label: "Plays", count: count("audio_play") },
      { label: "Searches", count: count("search_results") },
      {
        label: "Uploads / links submitted",
        count: uploads.reduce((sum, row) => sum + Number(row.count), 0),
      },
    ],
    entry: funnelRows([
      { label: "Visited", count: Number(engagement?.visits ?? 0) },
      { label: "Clicked Create", count: Number(engagement?.createClicks ?? 0) },
      {
        label: "Reached the signed-in editor",
        count: Number(engagement?.createForms ?? 0),
      },
    ]),
    engagement: funnelRows([
      { label: "Visited", count: Number(engagement?.visits ?? 0) },
      { label: "Played a sound", count: Number(engagement?.plays ?? 0) },
      {
        label: "Clicked share after playing",
        count: Number(engagement?.shares ?? 0),
      },
    ]),
    creation: funnelRows([
      { label: "Opened creation", count: Number(creation?.started ?? 0) },
      { label: "Selected a source", count: Number(creation?.selected ?? 0) },
      { label: "Reached details", count: Number(creation?.details ?? 0) },
      { label: "Clicked submit", count: Number(creation?.submitted ?? 0) },
      { label: "Queued for processing", count: Number(creation?.queued ?? 0) },
    ]),
    failures: [
      { label: "Preview failures", count: count("preview_failed") },
      { label: "Upload failures", count: count("upload_failed") },
      { label: "Share cancellations", count: count("share_canceled") },
      { label: "Share errors", count: count("share_failed") },
    ],
  };
}
