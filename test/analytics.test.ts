import { describe, expect, it, vi } from "vitest";
import {
  analyticsPath,
  analyticsRequestSchema,
} from "@/lib/analytics/analytics";
vi.mock("@/lib/db/prisma", () => ({
  requirePrisma: vi.fn(() => {
    throw new Error("Database must not be touched");
  }),
}));
vi.mock("@/server/services/admin-access", () => ({
  hasAdminAccess: vi.fn(async () => false),
}));
import {
  analyticsPeriod,
  funnelRows,
  getAdminAnalytics,
} from "@/server/services/admin-analytics";
import {
  deleteAdminWavv,
  getAdminWavvs,
  updateAdminWavv,
} from "@/server/services/admin-wavvs";
const context = {
  visitorId: "60426e80-0025-4f10-8662-8c4e9f741301",
  sessionId: "60426e80-0025-4f10-8662-8c4e9f741302",
};
describe("analytics boundaries", () => {
  it("accepts public paths without queries and excludes internal/private paths", () => {
    expect(analyticsPath("/pt-br/search?q=private-email")).toBe("/search");
    for (const path of [
      "/admin",
      "/api/auth",
      "/voice",
      "/account/private",
      "//example.com",
    ])
      expect(analyticsPath(path)).toBeNull();
  });
  it("rejects forged user attribution, server events, and free-form metadata", () => {
    const valid = {
      ...context,
      events: [{ id: context.visitorId, name: "page_view", path: "/" }],
    };
    expect(analyticsRequestSchema.safeParse(valid).success).toBe(true);
    for (const name of [
      "media_request",
      "share_handoff",
      "share_canceled",
      "share_failed",
    ]) {
      expect(
        analyticsRequestSchema.safeParse({
          ...valid,
          events: [{ ...valid.events[0], name }],
        }).success,
      ).toBe(false);
    }
    expect(
      analyticsRequestSchema.safeParse({ ...valid, userId: "someone-else" })
        .success,
    ).toBe(false);
    expect(
      analyticsRequestSchema.safeParse({
        ...valid,
        events: [{ ...valid.events[0], name: "submission_queued" }],
      }).success,
    ).toBe(false);
    expect(
      analyticsRequestSchema.safeParse({
        ...valid,
        events: [
          { ...valid.events[0], metadata: { email: "private@example.com" } },
        ],
      }).success,
    ).toBe(false);
  });
  it("bounds batches and context identifiers", () => {
    expect(
      analyticsRequestSchema.safeParse({
        ...context,
        events: Array.from({ length: 21 }, () => ({
          id: context.visitorId,
          name: "page_view",
        })),
      }).success,
    ).toBe(false);
    expect(
      analyticsRequestSchema.safeParse({
        ...context,
        visitorId: "forged",
        events: [{ id: context.visitorId, name: "page_view" }],
      }).success,
    ).toBe(false);
  });
  it("calculates drop-off without implying conversion for an empty cohort", () => {
    expect(
      funnelRows([
        { label: "Visited", count: 10 },
        { label: "Played", count: 6 },
        { label: "Shared", count: 2 },
      ]).map((row) => [row.dropOff, row.conversion]),
    ).toEqual([
      [null, null],
      [4, 60],
      [4, 33],
    ]);
    expect(
      funnelRows([
        { label: "Visited", count: 0 },
        { label: "Played", count: 0 },
      ])[1].conversion,
    ).toBeNull();
    expect(analyticsPeriod("unbounded")).toBe(30);
  });
  it("rejects unauthorized reads and mutations before database access", async () => {
    await expect(getAdminAnalytics(30)).rejects.toThrow(
      "Admin access required",
    );
    await expect(getAdminWavvs("")).rejects.toThrow("Admin access required");
    await expect(
      updateAdminWavv({ wavvId: "x", title: "x", tags: [] }, "PUBLISHED"),
    ).rejects.toThrow("Admin access required");
    await expect(deleteAdminWavv("x")).rejects.toThrow("Admin access required");
  });
});
