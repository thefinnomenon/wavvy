import { describe, expect, it } from "vitest";

import { aiTagNames, publicTagNames } from "@/lib/tag-provenance";

describe("tag provenance", () => {
  it("hides AI-only tags from public output", () => {
    const tags = [
      { source: "AI" as const, tag: { name: "funny" } },
      { source: "IMPORTED" as const, tag: { name: "quote" } },
    ];

    expect(publicTagNames(tags)).toEqual(["quote"]);
    expect(aiTagNames(tags)).toEqual(["funny"]);
  });

  it("keeps a tag visible when it has both explicit and AI provenance", () => {
    const tags = [
      { source: "USER" as const, tag: { name: "laugh" } },
      { source: "AI" as const, tag: { name: "laugh" } },
    ];

    expect(publicTagNames(tags)).toEqual(["laugh"]);
    expect(aiTagNames(tags)).toEqual(["laugh"]);
  });

  it("deduplicates multiple visible provenance records", () => {
    const tags = [
      { source: "USER" as const, tag: { name: "reaction" } },
      { source: "ADMIN" as const, tag: { name: "reaction" } },
    ];

    expect(publicTagNames(tags)).toEqual(["reaction"]);
  });
});
