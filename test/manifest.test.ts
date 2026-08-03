import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";
import { metadata } from "@/app/layout";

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

  it("provides a Wavvy browser icon through the Next.js icon convention", async () => {
    const icon = await readFile(
      new URL("../app/icon.svg", import.meta.url),
      "utf8",
    );

    expect(icon).toContain('fill="#ec4b36"');
    expect(icon).toContain('stroke="#fff"');
    expect(metadata.icons).toMatchObject({
      icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
    });
  });
});
