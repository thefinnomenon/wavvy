import { z } from "zod";

export const clientEventNames = [
  "page_view",
  "search_results",
  "audio_play",
  "share_clicked",
  "share_handoff",
  "share_canceled",
  "share_failed",
  "create_started",
  "create_clicked",
  "source_selected",
  "preview_ready",
  "preview_failed",
  "trim_confirmed",
  "cover_confirmed",
  "details_viewed",
  "submit_clicked",
  "upload_failed",
] as const;
export type AnalyticsEventName = (typeof clientEventNames)[number];
export const analyticsContextSchema = z.object({
  visitorId: z.string().uuid(),
  sessionId: z.string().uuid(),
  flowId: z.string().uuid().optional(),
});
export const analyticsEventSchema = z
  .object({
    id: z.string().uuid(),
    name: z.enum(clientEventNames),
    wavvId: z.string().min(1).max(128).optional(),
    path: z.string().max(240).optional(),
    metadata: z
      .object({
        source: z.enum(["file", "link"]).optional(),
        resultCount: z.number().int().min(0).max(1_000_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export const analyticsRequestSchema = analyticsContextSchema
  .extend({
    events: z.array(analyticsEventSchema).min(1).max(20),
  })
  .strict();
export function analyticsPath(path: string): string | null {
  const clean = path.split(/[?#]/)[0].replace(/^\/pt-br(?=\/|$)/, "") || "/";
  if (["/", "/search", "/create", "/account", "/sign-in"].includes(clean))
    return clean;
  if (/^\/wavvs\/[a-z0-9-]+$/.test(clean) && clean.length <= 240) return clean;
  return null;
}
