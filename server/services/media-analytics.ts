import { after } from "next/server";
import { classifyMediaReferrer } from "@/lib/analytics/media-request";
import { requestHasAdminPasswordAccess } from "@/lib/auth/admin-password";
import { requirePrisma } from "@/lib/db/prisma";
import { getAppUrl } from "@/lib/env/server";

export function recordMediaRequest(request: Request, response: Response) {
  if (
    request.method !== "GET" ||
    ![200, 206].includes(response.status) ||
    !response.headers.get("content-type")?.startsWith("audio/") ||
    requestHasAdminPasswordAccess(request)
  )
    return;
  const source = classifyMediaReferrer(
    request.headers.get("referer"),
    request.url,
    getAppUrl(),
  );
  if (source.source === "internal") return;
  after(async () => {
    try {
      await requirePrisma().analyticsEvent.create({
        data: { name: "media_request", metadata: source },
      });
    } catch {
      console.error("Media request analytics could not be recorded");
    }
  });
}
