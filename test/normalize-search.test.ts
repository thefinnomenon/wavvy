import { describe, expect, it } from "vitest";

import { searchSounds } from "@/data/demo-sounds";
import { normalizeSearch } from "@/lib/normalize-search";

describe("Portuguese search normalization", () => {
  it("lowercases, trims, removes accents, punctuation, and repeated spaces", () => {
    expect(normalizeSearch("  NÃO   É possível! ")).toBe("nao e possivel");
  });

  it("matches normalized demo sounds", () => {
    const results = searchSounds("NAO É POSSÍVEL");
    expect(results.waves.map((sound) => sound.slug)).toContain(
      "nao-e-possivel",
    );
  });

  it("matches aliases", () => {
    const results = searchSounds("mds");
    expect(results.waves.map((sound) => sound.slug)).toEqual([
      "meu-deus-do-ceu",
    ]);
  });
});
