import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/server/services/upload-access", () => ({
  getUploadActorForRequest: async () => ({ id: "test-user" }),
}));
vi.mock("@/server/importers/rapidapi-media", () => ({
  canResolveWithProviderApi: () => true,
  rapidApiMetadata: () => ({}),
  resolveProviderMediaCandidates: vi.fn(async function* () {
    yield {
      downloader: "savenow",
      mediaUrl: "https://provider.example/file",
      host: "provider.example",
      endpoint: "/download",
    };
  }),
}));
import { POST } from "@/app/api/admin/source-previews/route";
import { resolveProviderMediaCandidates } from "@/server/importers/rapidapi-media";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it("preserves Shorts URLs for acquisition and reports advertising HTML as a failed preview", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response("<head><script>advertising</script></head>", {
          headers: { "content-type": "text/html" },
        }),
    ),
  );
  const original = "https://www.youtube.com/shorts/A3dtwxN3R_M";
  const response = await POST(
    new Request("http://localhost:3001/api/source-previews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: original }),
    }),
  );
  expect(resolveProviderMediaCandidates).toHaveBeenCalledWith({
    provider: "youtube",
    url: original,
  });
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({
    message:
      "YouTube download is temporarily unavailable: SaveNow returned a webpage instead of media. Try another source or upload the file.",
  });
});
