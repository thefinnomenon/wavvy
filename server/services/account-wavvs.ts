import { unlink } from "node:fs/promises";
import path from "node:path";

import type { WavvStatus } from "@prisma/client";

import { isR2Configured } from "@/lib/env/server";
import type { Locale } from "@/lib/i18n/config";
import { localDataDir } from "@/lib/local-data-dir";
import { mediaStorage } from "@/lib/storage/media-storage";
import { localizedTagName } from "@/lib/tags/catalog";
import {
  ownedWavvWhere,
  uniqueWavvObjectKeys,
  type EditableWavvInput,
} from "@/lib/waves/editor";
import { requirePrisma } from "@/lib/db/prisma";
import { replaceWavvTags } from "@/server/services/wavv-tags";

const ACCOUNT_WAVVS_PAGE_SIZE = 12;

export type AccountWavv = {
  id: string;
  slug: string;
  title: string;
  status: WavvStatus;
  tags: string[];
  imageUrl?: string;
  audioUrl: string;
  videoUrl?: string;
};

export type AccountWavvPage = {
  wavvs: AccountWavv[];
  nextCursor: string | null;
  hasPreviousPage: boolean;
};

export class AccountWavvNotFoundError extends Error {
  constructor() {
    super("This Wavv could not be found in your account.");
    this.name = "AccountWavvNotFoundError";
  }
}

export async function getAccountWavvs(
  userId: string,
  locale: Locale,
  requestedCursor?: string,
): Promise<AccountWavvPage> {
  const prisma = requirePrisma();
  const cursor = requestedCursor
    ? await prisma.wavv.findFirst({
        where: ownedWavvWhere(userId, requestedCursor),
        select: { id: true },
      })
    : null;
  const rows = await prisma.wavv.findMany({
    relationLoadStrategy: "join",
    where: { uploaderId: userId },
    take: ACCOUNT_WAVVS_PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      imageKey: true,
      audioKey: true,
      videoKey: true,
      tags: {
        where: { source: "USER" },
        select: {
          tag: {
            select: { name: true },
          },
        },
      },
    },
  });
  const hasMore = rows.length > ACCOUNT_WAVVS_PAGE_SIZE;
  const pageRows = hasMore ? rows.slice(0, ACCOUNT_WAVVS_PAGE_SIZE) : rows;

  return {
    wavvs: pageRows.map((wavv) => ({
      id: wavv.id,
      slug: wavv.slug,
      title: wavv.title,
      status: wavv.status,
      tags: wavv.tags.map(({ tag }) => localizedTagName(tag.name, locale)),
      imageUrl: wavv.imageKey ? `/media/${wavv.imageKey}` : undefined,
      audioUrl: `/media/${wavv.audioKey}`,
      videoUrl: wavv.videoKey ? `/media/${wavv.videoKey}` : undefined,
    })),
    nextCursor: hasMore ? (pageRows.at(-1)?.id ?? null) : null,
    hasPreviousPage: Boolean(cursor),
  };
}

export async function updateAccountWavv(
  userId: string,
  input: EditableWavvInput,
) {
  const prisma = requirePrisma();

  return prisma.$transaction(async (transaction) => {
    const wavv = await transaction.wavv.findFirst({
      where: ownedWavvWhere(userId, input.wavvId),
      select: {
        id: true,
        slug: true,
        originalSubmissionId: true,
      },
    });

    if (!wavv) {
      throw new AccountWavvNotFoundError();
    }

    await transaction.wavv.update({
      where: ownedWavvWhere(userId, wavv.id),
      data: { title: input.title },
      select: { id: true },
    });
    await replaceWavvTags(transaction, wavv.id, [
      { source: "USER", tags: input.tags },
    ]);
    await transaction.wavvSemanticIndex.deleteMany({
      where: { wavvId: wavv.id },
    });

    if (wavv.originalSubmissionId) {
      await transaction.submission.updateMany({
        where: {
          id: wavv.originalSubmissionId,
          userId,
        },
        data: {
          submittedTitle: input.title,
          submittedTags: input.tags,
        },
      });
    }

    return { slug: wavv.slug };
  });
}

export async function deleteAccountWavv(userId: string, wavvId: string) {
  const prisma = requirePrisma();
  const deleted = await prisma.$transaction(async (transaction) => {
    const wavv = await transaction.wavv.findFirst({
      where: ownedWavvWhere(userId, wavvId),
      select: {
        id: true,
        slug: true,
        imageKey: true,
        audioKey: true,
        videoKey: true,
        originalSubmission: {
          select: {
            id: true,
            originalObjectKey: true,
          },
        },
      },
    });

    if (!wavv) {
      throw new AccountWavvNotFoundError();
    }

    await transaction.importCandidate.updateMany({
      where: { approvedWavvId: wavv.id },
      data: { approvedWavvId: null },
    });
    await transaction.wavv.delete({
      where: ownedWavvWhere(userId, wavv.id),
      select: { id: true },
    });

    if (wavv.originalSubmission) {
      await transaction.submission.updateMany({
        where: {
          id: wavv.originalSubmission.id,
          userId,
        },
        data: { status: "ARCHIVED" },
      });
    }

    return {
      slug: wavv.slug,
      objectKeys: uniqueWavvObjectKeys([
        wavv.imageKey,
        wavv.audioKey,
        wavv.videoKey,
        wavv.originalSubmission?.originalObjectKey,
      ]),
    };
  });

  const failedCleanupCount = await cleanupWavvObjects(
    wavvId,
    deleted.objectKeys,
  );
  return { slug: deleted.slug, failedCleanupCount };
}

export async function cleanupWavvObjects(wavvId: string, objectKeys: string[]) {
  const cleanupResults = await Promise.allSettled(
    objectKeys.map(deleteStoredObject),
  );
  const failedCleanupCount = cleanupResults.filter(
    ({ status }) => status === "rejected",
  ).length;

  if (failedCleanupCount) {
    console.error("Account Wavv media cleanup failed", {
      wavvId,
      failedObjectCount: failedCleanupCount,
    });
  }

  return failedCleanupCount;
}

async function deleteStoredObject(key: string) {
  if (key.startsWith("local/")) {
    const root = path.resolve(localDataDir());
    const target = path.resolve(root, key.slice("local/".length));

    if (!target.startsWith(`${root}${path.sep}`)) {
      throw new Error(
        "Refusing to delete a local object outside media storage.",
      );
    }

    try {
      await unlink(target);
    } catch (error) {
      if (!isFileNotFoundError(error)) {
        throw error;
      }
    }
    return;
  }

  if (isR2Configured()) {
    await mediaStorage.deleteObject(key);
  }
}

function isFileNotFoundError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
