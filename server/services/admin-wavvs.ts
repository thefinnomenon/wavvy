import type { WavvStatus } from "@prisma/client";
import { requirePrisma } from "@/lib/db/prisma";
import { hasAdminAccess } from "@/server/services/admin-access";
import { replaceWavvTags } from "@/server/services/wavv-tags";
import { cleanupWavvObjects } from "@/server/services/account-wavvs";
import {
  uniqueWavvObjectKeys,
  type EditableWavvInput,
} from "@/lib/waves/editor";

export async function getAdminWavvs(
  query: string,
  status?: WavvStatus,
  cursor?: string,
) {
  if (!(await hasAdminAccess())) throw new Error("Admin access required.");
  const rows = await requirePrisma().wavv.findMany({
    where: {
      ...(query
        ? {
            OR: [
              { title: { contains: query, mode: "insensitive" } },
              { slug: { contains: query, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(status ? { status } : {}),
    },
    relationLoadStrategy: "join",
    take: 13,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      imageKey: true,
      audioKey: true,
      tags: {
        where: { source: { not: "AI" } },
        select: { tag: { select: { name: true } } },
      },
    },
  });
  return {
    wavvs: rows.slice(0, 12).map((wavv) => ({
      id: wavv.id,
      slug: wavv.slug,
      title: wavv.title,
      status: wavv.status,
      tags: [...new Set(wavv.tags.map(({ tag }) => tag.name))],
      audioUrl: `/media/${wavv.audioKey}`,
      imageUrl: wavv.imageKey ? `/media/${wavv.imageKey}` : undefined,
    })),
    nextCursor: rows.length > 12 ? rows[11].id : null,
  };
}
export async function updateAdminWavv(
  input: EditableWavvInput,
  status: WavvStatus,
) {
  if (!(await hasAdminAccess())) throw new Error("Admin access required.");
  return requirePrisma().$transaction(async (transaction) => {
    const wavv = await transaction.wavv.update({
      where: { id: input.wavvId },
      data: {
        title: input.title,
        status,
        ...(status === "PUBLISHED" ? { publishedAt: new Date() } : {}),
      },
      select: { id: true, slug: true, originalSubmissionId: true },
    });
    await transaction.wavvTag.deleteMany({
      where: { wavvId: wavv.id, source: { in: ["USER", "IMPORTED"] } },
    });
    await replaceWavvTags(transaction, wavv.id, [
      { source: "ADMIN", tags: input.tags },
    ]);
    await transaction.wavvSemanticIndex.deleteMany({
      where: { wavvId: wavv.id },
    });
    if (wavv.originalSubmissionId)
      await transaction.submission.update({
        where: { id: wavv.originalSubmissionId },
        data: {
          submittedTitle: input.title,
          submittedTags: input.tags,
          status:
            status === "PUBLISHED"
              ? "PUBLISHED"
              : status === "ARCHIVED"
                ? "ARCHIVED"
                : "READY_FOR_REVIEW",
        },
      });
    return { slug: wavv.slug };
  });
}
export async function deleteAdminWavv(wavvId: string) {
  if (!(await hasAdminAccess())) throw new Error("Admin access required.");
  const deleted = await requirePrisma().$transaction(async (transaction) => {
    const wavv = await transaction.wavv.findUniqueOrThrow({
      where: { id: wavvId },
      select: {
        id: true,
        slug: true,
        imageKey: true,
        audioKey: true,
        videoKey: true,
        originalSubmissionId: true,
      },
    });
    await transaction.importCandidate.updateMany({
      where: { approvedWavvId: wavv.id },
      data: { approvedWavvId: null },
    });
    await transaction.wavv.delete({ where: { id: wavv.id } });
    if (wavv.originalSubmissionId)
      await transaction.submission.update({
        where: { id: wavv.originalSubmissionId },
        data: { status: "ARCHIVED" },
      });
    const objectKeys = uniqueWavvObjectKeys([
      wavv.imageKey,
      wavv.audioKey,
      wavv.videoKey,
    ]);
    const shared = await transaction.wavv.findMany({
      where: {
        OR: [
          { imageKey: { in: objectKeys } },
          { audioKey: { in: objectKeys } },
          { videoKey: { in: objectKeys } },
        ],
      },
      select: { imageKey: true, audioKey: true, videoKey: true },
    });
    const sharedKeys = new Set(
      shared.flatMap((row) =>
        uniqueWavvObjectKeys([row.imageKey, row.audioKey, row.videoKey]),
      ),
    );
    return {
      slug: wavv.slug,
      objectKeys: objectKeys.filter((key) => !sharedKeys.has(key)),
    };
  });
  const failedCleanupCount = await cleanupWavvObjects(
    wavvId,
    deleted.objectKeys,
  );
  return { slug: deleted.slug, failedCleanupCount };
}
