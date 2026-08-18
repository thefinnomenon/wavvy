import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import { localeFromLanguageHeader, localePath } from "@/lib/i18n/config";
import { translate } from "@/lib/i18n/dictionaries";
import { proxy } from "@/proxy";

describe("Wavvy localization", () => {
  it("selects Brazilian Portuguese for Portuguese browser languages", () => {
    expect(localeFromLanguageHeader("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt-BR");
    expect(localeFromLanguageHeader("pt-PT,en;q=0.8")).toBe("pt-BR");
    expect(localeFromLanguageHeader("en-US,en;q=0.9")).toBe("en");
  });

  it("builds localized paths without duplicating the prefix", () => {
    expect(localePath("/search?q=receba", "pt-BR")).toBe(
      "/pt-br/search?q=receba",
    );
    expect(localePath("/pt-br/search?q=receba", "pt-BR")).toBe(
      "/pt-br/search?q=receba",
    );
    expect(localePath("/pt-br/search?q=receba", "en")).toBe("/search?q=receba");
  });

  it("interpolates translated Brazilian Portuguese copy", () => {
    expect(translate("pt-BR", "home.count", { count: "1.234" })).toBe(
      "Pesquise entre 1.234 Wavvs para encontrar o som perfeito.",
    );
  });

  it("redirects Portuguese browsers to the Portuguese site", () => {
    const response = proxy(
      new NextRequest("https://wavvy.cc/search?q=receba", {
        headers: { "accept-language": "pt-BR,pt;q=0.9,en;q=0.8" },
      }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://wavvy.cc/pt-br/search?q=receba",
    );
  });

  it("honors and saves an explicit English choice", () => {
    const response = proxy(
      new NextRequest("https://wavvy.cc/pt-br/search?lang=en&q=receba", {
        headers: { cookie: "wavvy-locale=pt-BR" },
      }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://wavvy.cc/search?q=receba",
    );
    expect(response.cookies.get("wavvy-locale")?.value).toBe("en");
  });
});
