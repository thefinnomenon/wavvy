"use server";

import { revalidatePath } from "next/cache";

import { requirePrisma } from "@/lib/db/prisma";
import { getAdminActor } from "@/server/services/admin-access";

export async function updateSubmissionMetadata(formData: FormData) {
  const user = await getAdminActor();

  if (!user) {
    return;
  }

  const submissionId = readString(formData, "submissionId");

  if (!submissionId) {
    return;
  }

  await requirePrisma().submission.update({
    where: { id: submissionId },
    data: {
      submittedTitle: readString(formData, "title") || "Untitled Wavv",
      submittedDescription: readString(formData, "description") || null,
      submittedLanguage: readString(formData, "language") || "und",
      submittedTags: parseTags(readString(formData, "tags")),
    },
  });

  revalidatePath("/admin/submissions");
  revalidatePath("/admin/review");
}

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseTags(input: string) {
  return input
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 12);
}
