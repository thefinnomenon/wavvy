import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyMediaReferrer } from "@/lib/analytics/media-request";
const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  create: vi.fn(async () => ({})),
  admin: vi.fn(() => false),
}));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/db/prisma", () => ({
  requirePrisma: () => ({ analyticsEvent: { create: mocks.create } }),
}));
vi.mock("@/lib/auth/admin-password", () => ({
  requestHasAdminPasswordAccess: mocks.admin,
}));
vi.mock("@/lib/env/server", () => ({ getAppUrl: () => "https://wavvy.cc" }));
import { recordMediaRequest } from "@/server/services/media-analytics";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.admin.mockReturnValue(false);
});
describe("media request classification", () => {
  const classify = (referrer: string | null) =>
    classifyMediaReferrer(
      referrer,
      "https://preview.vercel.app/media/file.mp3",
      "https://wavvy.cc",
    );
  it("excludes first-party hosts without excluding lookalike domains", () => {
    for (const host of ["wavvy.cc", "www.wavvy.cc", "preview.vercel.app"]) {
      expect(classify(`https://${host}/search?q=private`)).toEqual({
        source: "internal",
      });
    }
    expect(
      classify("https://wavvy.cc.evil.example/private?token=secret"),
    ).toEqual({ source: "external", referrerHost: "wavvy.cc.evil.example" });
  });
  it("treats omitted and unusable referrers as unknown", () => {
    for (const referrer of [
      null,
      "",
      "garbage",
      "file:///private",
      "javascript:alert(1)",
    ]) {
      expect(classify(referrer)).toEqual({ source: "unknown" });
    }
  });
  it("stores only the referring hostname", () => {
    expect(
      classify("https://EXAMPLE.com:8443/private?token=secret#fragment"),
    ).toEqual({ source: "external", referrerHost: "example.com" });
  });
});
describe("media recording", () => {
  const request = (referrer?: string, method = "GET") =>
    new Request("https://wavvy.cc/media/file.mp3", {
      method,
      headers: referrer ? { referer: referrer } : {},
    });
  it("records successful external partial audio responses after serving", async () => {
    recordMediaRequest(
      request("https://chat.example/private?token=secret"),
      new Response(null, {
        status: 206,
        headers: { "content-type": "audio/mpeg" },
      }),
    );
    expect(mocks.create).not.toHaveBeenCalled();
    await mocks.after.mock.calls[0][0]();
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        name: "media_request",
        metadata: { source: "external", referrerHost: "chat.example" },
      },
    });
  });
  it("records missing referrers as unknown", async () => {
    recordMediaRequest(
      request(),
      new Response(null, { headers: { "content-type": "audio/mpeg" } }),
    );
    await mocks.after.mock.calls[0][0]();
    expect(mocks.create).toHaveBeenCalledWith({
      data: { name: "media_request", metadata: { source: "unknown" } },
    });
  });
  it("excludes HEAD, images, failures, internal traffic and admins", () => {
    const audio = new Response(null, {
      headers: { "content-type": "audio/mpeg" },
    });
    recordMediaRequest(request(undefined, "HEAD"), audio);
    recordMediaRequest(
      request(),
      new Response(null, { headers: { "content-type": "image/jpeg" } }),
    );
    recordMediaRequest(
      request(),
      new Response(null, {
        status: 404,
        headers: { "content-type": "audio/mpeg" },
      }),
    );
    recordMediaRequest(request("https://wavvy.cc/search"), audio);
    mocks.admin.mockReturnValue(true);
    recordMediaRequest(request("https://chat.example"), audio);
    expect(mocks.after).not.toHaveBeenCalled();
  });
  it("does not propagate analytics write failures", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.create.mockRejectedValueOnce(new Error("database unavailable"));
    recordMediaRequest(
      request(),
      new Response(null, { headers: { "content-type": "audio/mpeg" } }),
    );
    await expect(mocks.after.mock.calls[0][0]()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      "Media request analytics could not be recorded",
    );
    log.mockRestore();
  });
});
