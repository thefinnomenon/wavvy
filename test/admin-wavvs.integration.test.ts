import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/server/services/admin-access", () => ({
  hasAdminAccess: async () => true,
}));
describe.skipIf(process.env.WAVVY_RUN_LOCAL_DB_TESTS !== "1")(
  "admin management against local Postgres",
  () => {
    it("edits visible tags and status, deletes records, and preserves shared media until its final reference is deleted", async () => {
      loadEnvConfig(process.cwd(), true);
      const url = process.env.DATABASE_URL;
      if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname))
        throw new Error("Integration tests require a local database.");
      const prisma = new PrismaClient();
      const prefix = `wavvy-admin-test-${randomUUID()}`;
      const tag = `e2e-${prefix.slice(-12)}`;
      const directory = `.local/${prefix}`;
      const key = `local/${prefix}/audio.mp3`;
      let categoryId: string | undefined;
      try {
        const { updateAdminWavv, deleteAdminWavv } =
          await import("@/server/services/admin-wavvs");
        await mkdir(directory, { recursive: true });
        await writeFile(`${directory}/audio.mp3`, "test media");
        const category = await prisma.category.create({
          data: { name: "Admin E2E", slug: prefix },
        });
        categoryId = category.id;
        const first = await prisma.wavv.create({
          data: {
            title: "Before",
            slug: `${prefix}-one`,
            categoryId: category.id,
            audioKey: key,
            durationSeconds: 1,
            status: "PUBLISHED",
          },
        });
        const second = await prisma.wavv.create({
          data: {
            title: "Shared",
            slug: `${prefix}-two`,
            categoryId: category.id,
            audioKey: key,
            durationSeconds: 1,
            status: "PUBLISHED",
          },
        });
        await prisma.analyticsEvent.create({
          data: {
            id: `${prefix}-share`,
            name: "share_clicked",
            wavvId: first.id,
          },
        });
        await updateAdminWavv(
          { wavvId: first.id, title: "After", tags: [tag] },
          "ARCHIVED",
        );
        const edited = await prisma.wavv.findUniqueOrThrow({
          where: { id: first.id },
          include: { tags: { include: { tag: true } } },
        });
        expect(edited.title).toBe("After");
        expect(edited.status).toBe("ARCHIVED");
        expect(edited.tags.map((row) => [row.source, row.tag.name])).toEqual([
          ["ADMIN", tag],
        ]);
        await deleteAdminWavv(first.id);
        expect(
          await prisma.wavv.findUnique({ where: { id: first.id } }),
        ).toBeNull();
        expect(
          (
            await prisma.analyticsEvent.findUniqueOrThrow({
              where: { id: `${prefix}-share` },
            })
          ).wavvId,
        ).toBeNull();
        expect(await readFile(`${directory}/audio.mp3`, "utf8")).toBe(
          "test media",
        );
        await deleteAdminWavv(second.id);
        await expect(readFile(`${directory}/audio.mp3`)).rejects.toThrow();
      } finally {
        await prisma.analyticsEvent.deleteMany({
          where: { id: `${prefix}-share` },
        });
        await prisma.wavv.deleteMany({
          where: { slug: { startsWith: prefix } },
        });
        if (categoryId)
          await prisma.category.deleteMany({ where: { id: categoryId } });
        await prisma.tag.deleteMany({
          where: { name: tag, wavvs: { none: {} } },
        });
        await rm(directory, { recursive: true, force: true });
        await prisma.$disconnect();
      }
    });
  },
);
