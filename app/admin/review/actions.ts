"use server";

import { revalidatePath, updateTag } from "next/cache";

import { wavvDetailCacheTag } from "@/lib/cache/wavvs";
import { requirePrisma } from "@/lib/db/prisma";
import { getAdminActor } from "@/server/services/admin-access";

export async function publishWavv(formData: FormData) {
  const user = await getAdminActor();

  if (!user) {
    return;
  }

  const wavvId = formData.get("wavvId");

  if (typeof wavvId !== "string" || !wavvId) {
    return;
  }

  const prisma = requirePrisma();
  const wavv = await prisma.wavv.update({
    where: { id: wavvId },
    data: {
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
    select: {
      slug: true,
    },
  });

  updateTag(wavvDetailCacheTag(wavv.slug));
  revalidatePath("/admin/review");
  revalidatePath("/admin/wavvs");
  revalidatePath("/search");
}

export async function deleteReviewWavv(formData: FormData) {
  const user = await getAdminActor();

  if (!user) {
    return;
  }

  const wavvId = formData.get("wavvId");

  if (typeof wavvId !== "string" || !wavvId) {
    return;
  }

  const prisma = requirePrisma();
  const wavv = await prisma.wavv.findUnique({
    where: { id: wavvId },
    select: {
      id: true,
      originalSubmissionId: true,
      status: true,
    },
  });

  if (!wavv || wavv.status !== "READY_FOR_REVIEW") {
    return;
  }

  await prisma.$transaction([
    prisma.wavv.delete({
      where: { id: wavv.id },
    }),
    ...(wavv.originalSubmissionId
      ? [
          prisma.submission.update({
            where: { id: wavv.originalSubmissionId },
            data: {
              status: "ARCHIVED",
            },
          }),
        ]
      : []),
  ]);

  revalidatePath("/admin/review");
  revalidatePath("/admin/submissions");
  revalidatePath("/admin/wavvs");
  revalidatePath("/search");
}
