import { after } from "next/server";
import {
  analyticsContextSchema,
  analyticsPath,
} from "@/lib/analytics/analytics";
import { requirePrisma } from "@/lib/db/prisma";
import { requestHasAdminPasswordAccess } from "@/lib/auth/admin-password";
export function recordQueuedSubmission(
  request: Request,
  userId: string,
  submissionId: string,
) {
  if (requestHasAdminPasswordAccess(request)) return;
  const context = analyticsContextSchema.safeParse({
    visitorId: request.headers.get("x-wavvy-visitor-id"),
    sessionId: request.headers.get("x-wavvy-session-id"),
    flowId: request.headers.get("x-wavvy-flow-id") ?? undefined,
  });
  let path: string | null = null;
  try {
    path = analyticsPath(
      new URL(request.headers.get("referer") ?? request.url).pathname,
    );
  } catch {
    return;
  }
  if (!context.success || !path) return;
  after(async () => {
    try {
      await requirePrisma().analyticsEvent.createMany({
        data: [
          {
            id: `queued:${submissionId}`,
            name: "submission_queued",
            userId,
            submissionId,
            ...context.data,
          },
        ],
        skipDuplicates: true,
      });
    } catch {
      console.error("Submission analytics could not be recorded", {
        submissionId,
      });
    }
  });
}
