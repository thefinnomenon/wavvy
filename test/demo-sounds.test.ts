import { describe, expect, it } from "vitest";

import { getSoundBySlug, getSoundSlugs } from "@/data/demo-sounds";

describe("demo sound lookup", () => {
  it("finds sounds by slug", () => {
    expect(getSoundBySlug("receba")?.title).toBe("Receba!");
  });

  it("returns static route slugs", () => {
    expect(getSoundSlugs()).toContain("ta-maluco");
  });
});
