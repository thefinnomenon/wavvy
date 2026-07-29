import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";

describe("web app manifest", () => {
  it("launches Wavvy as a standalone Home Screen app", () => {
    expect(manifest()).toMatchObject({
      id: "/",
      name: "Wavvy",
      short_name: "Wavvy",
      start_url: "/",
      display: "standalone",
      theme_color: "#ec4b36",
    });
  });

  it("provides standard and maskable PNG icons", () => {
    const icons = manifest().icons ?? [];

    expect(icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: "/icons/icon-192.png",
          sizes: "192x192",
          type: "image/png",
        }),
        expect.objectContaining({
          src: "/icons/icon-512-maskable.png",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );
  });
});
