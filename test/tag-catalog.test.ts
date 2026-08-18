import { describe, expect, it } from "vitest";

import { searchDemoWavvs } from "@/lib/search/wave-search";
import {
  canonicalTagName,
  equivalentTagNormalizedNames,
  localizedTagName,
} from "@/lib/tags/catalog";

describe("localized tag catalog", () => {
  it("maps English and Portuguese terms to one canonical tag", () => {
    expect(canonicalTagName("Funny")).toBe("funny");
    expect(canonicalTagName("Engraçado")).toBe("funny");
    expect(canonicalTagName("cômica")).toBe("funny");
  });

  it("uses localized labels while preserving unknown tags", () => {
    expect(localizedTagName("funny", "pt-BR")).toBe("Engraçado");
    expect(localizedTagName("engraçado", "en")).toBe("Funny");
    expect(localizedTagName("internet classic", "pt-BR")).toBe(
      "internet classic",
    );
  });

  it("expands a translated search to all equivalent stored terms", () => {
    expect(equivalentTagNormalizedNames("música")).toEqual(
      expect.arrayContaining(["music", "musica", "song", "cancao"]),
    );
  });

  it("finds a canonically tagged demo Wavv using a Portuguese tag", () => {
    const result = searchDemoWavvs({ query: "engraçado" });

    expect(result.waves.map(({ slug }) => slug)).toContain("que-isso-cara");
  });
});
