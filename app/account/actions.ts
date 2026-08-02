"use server";

import { revalidatePath, updateTag } from "next/cache";

import {
  HOMEPAGE_WAVVS_CACHE_TAG,
  wavvDetailCacheTag,
} from "@/lib/cache/wavvs";
import { parseEditableWavvInput, parseOwnedWavvId } from "@/lib/waves/editor";
import {
  AccountWavvNotFoundError,
  deleteAccountWavv,
  updateAccountWavv,
} from "@/server/services/account-wavvs";
import { getCurrentUser } from "@/server/services/auth-session";

export type AccountWavvActionState = {
  status: "idle" | "success" | "error";
  message: string;
};

export async function saveAccountWavv(
  _previousState: AccountWavvActionState,
  formData: FormData,
): Promise<AccountWavvActionState> {
  const user = await getCurrentUser();

  if (!user) {
    return {
      status: "error",
      message: "Your session expired. Sign in and try again.",
    };
  }

  const input = parseEditableWavvInput(formData);

  if (!input.ok) {
    return { status: "error", message: input.message };
  }

  try {
    const wavv = await updateAccountWavv(user.id, input.data);
    invalidateWavvPages(wavv.slug);

    return { status: "success", message: "Wavv updated." };
  } catch (error) {
    if (error instanceof AccountWavvNotFoundError) {
      return { status: "error", message: error.message };
    }

    console.error("Account Wavv update failed", {
      wavvId: input.data.wavvId,
    });
    return {
      status: "error",
      message: "The Wavv could not be updated. Try again.",
    };
  }
}

export async function removeAccountWavv(
  _previousState: AccountWavvActionState,
  formData: FormData,
): Promise<AccountWavvActionState> {
  const user = await getCurrentUser();

  if (!user) {
    return {
      status: "error",
      message: "Your session expired. Sign in and try again.",
    };
  }

  const parsedWavvId = parseOwnedWavvId(formData);

  if (!parsedWavvId.success) {
    return { status: "error", message: "Choose a Wavv to delete." };
  }

  try {
    const wavv = await deleteAccountWavv(user.id, parsedWavvId.data);
    invalidateWavvPages(wavv.slug);

    return { status: "success", message: "Wavv deleted." };
  } catch (error) {
    if (error instanceof AccountWavvNotFoundError) {
      return { status: "error", message: error.message };
    }

    console.error("Account Wavv deletion failed", {
      wavvId: parsedWavvId.data,
    });
    return {
      status: "error",
      message: "The Wavv could not be deleted. Try again.",
    };
  }
}

function invalidateWavvPages(slug: string) {
  updateTag(HOMEPAGE_WAVVS_CACHE_TAG);
  updateTag(wavvDetailCacheTag(slug));
  revalidatePath("/");
  revalidatePath("/account");
  revalidatePath("/search");
  revalidatePath(`/wavvs/${slug}`);
}
