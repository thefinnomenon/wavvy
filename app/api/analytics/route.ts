import { NextResponse } from "next/server";
import {
  analyticsPath,
  analyticsRequestSchema,
} from "@/lib/analytics/analytics";
import { auth } from "@/lib/auth/server";
import { requirePrisma } from "@/lib/db/prisma";
import { requestHasAdminPasswordAccess } from "@/lib/auth/admin-password";
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    return NextResponse.json({ message: "Invalid origin." }, { status: 403 });
  if (requestHasAdminPasswordAccess(request))
    return new NextResponse(null, { status: 204 });
  const body = await request.text();
  if (body.length > 12_000)
    return NextResponse.json(
      { message: "Request too large." },
      { status: 413 },
    );
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return NextResponse.json({ message: "Invalid request." }, { status: 400 });
  }
  const parsed = analyticsRequestSchema.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.events.some(
      (event) => !event.path || !analyticsPath(event.path),
    )
  )
    return NextResponse.json({ message: "Invalid event." }, { status: 400 });
  if (
    parsed.data.events.some(
      (event) =>
        (event.name === "audio_play" || event.name.startsWith("share_")) &&
        !event.wavvId,
    )
  )
    return NextResponse.json(
      { message: "A sound is required." },
      { status: 400 },
    );
  try {
    const prisma = requirePrisma();
    const { visitorId, sessionId, flowId, events } = parsed.data;
    const recent = await prisma.analyticsEvent.count({
      where: { visitorId, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });
    if (recent + events.length > 120)
      return NextResponse.json(
        { message: "Too many events." },
        { status: 429 },
      );
    const [session, wavvs] = await Promise.all([
      auth.api.getSession({ headers: request.headers }),
      prisma.wavv.findMany({
        where: {
          id: {
            in: events.flatMap((event) => (event.wavvId ? [event.wavvId] : [])),
          },
          status: "PUBLISHED",
        },
        select: { id: true },
      }),
    ]);
    const validIds = new Set(wavvs.map((wavv) => wavv.id));
    if (events.some((event) => event.wavvId && !validIds.has(event.wavvId)))
      return NextResponse.json({ message: "Wavv not found." }, { status: 400 });
    await prisma.analyticsEvent.createMany({
      data: events.map((event) => ({
        ...event,
        path: analyticsPath(event.path ?? "/"),
        visitorId,
        sessionId,
        flowId,
        userId: session?.user.id,
      })),
      skipDuplicates: true,
    });
    return new NextResponse(null, { status: 204 });
  } catch {
    console.error("Analytics ingestion failed");
    return NextResponse.json(
      { message: "Tracking temporarily unavailable." },
      { status: 503 },
    );
  }
}
