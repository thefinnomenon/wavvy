"use server";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import {
  HOMEPAGE_WAVVS_CACHE_TAG,
  wavvDetailCacheTag,
} from "@/lib/cache/wavvs";
import { parseEditableWavvInput, parseOwnedWavvId } from "@/lib/waves/editor";
import { hasAdminAccess } from "@/server/services/admin-access";
import {
  deleteAdminWavv,
  updateAdminWavv,
} from "@/server/services/admin-wavvs";
import type { AccountWavvActionState } from "@/app/account/actions";
const statusSchema = z.enum([
  "DRAFT",
  "READY_FOR_REVIEW",
  "APPROVED",
  "PUBLISHED",
  "REJECTED",
  "ARCHIVED",
]);
export async function saveAdminWavv(
  _state: AccountWavvActionState,
  form: FormData,
): Promise<AccountWavvActionState> {
  if (!(await hasAdminAccess()))
    return { status: "error", message: "Unlock admin before saving." };
  const parsed = parseEditableWavvInput(form);
  const status = statusSchema.safeParse(form.get("status"));
  if (!parsed.ok) return { status: "error", message: parsed.message };
  if (!status.success)
    return { status: "error", message: "Choose a valid status." };
  try {
    const wavv = await updateAdminWavv(parsed.data, status.data);
    invalidate(wavv.slug);
    return { status: "success", message: "Wavv updated." };
  } catch {
    console.error("Admin Wavv update failed", { wavvId: parsed.data.wavvId });
    return {
      status: "error",
      message: "Could not save this Wavv. Refresh and try again.",
    };
  }
}
export async function removeAdminWavv(
  _state: AccountWavvActionState,
  form: FormData,
): Promise<AccountWavvActionState> {
  if (!(await hasAdminAccess()))
    return { status: "error", message: "Unlock admin before deleting." };
  const id = parseOwnedWavvId(form);
  if (!id.success) return { status: "error", message: "Choose a Wavv." };
  try {
    const wavv = await deleteAdminWavv(id.data);
    invalidate(wavv.slug);
    return {
      status: "success",
      message: wavv.failedCleanupCount
        ? "Wavv removed. Some media cleanup failed; check server logs."
        : "Wavv deleted.",
    };
  } catch {
    console.error("Admin Wavv deletion failed", { wavvId: id.data });
    return {
      status: "error",
      message: "Could not delete this Wavv. Refresh and try again.",
    };
  }
}
function invalidate(slug: string) {
  updateTag(HOMEPAGE_WAVVS_CACHE_TAG);
  updateTag(wavvDetailCacheTag(slug));
  for (const path of [
    "/",
    "/search",
    "/account",
    "/admin",
    "/admin/wavvs",
    `/wavvs/${slug}`,
  ])
    revalidatePath(path);
}
