"use server";

import { revalidatePath, updateTag } from "next/cache";

import {
  HOMEPAGE_WAVVS_CACHE_TAG,
  wavvDetailCacheTag,
} from "@/lib/cache/wavvs";
import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/config";
import { translate } from "@/lib/i18n/dictionaries";
import { parseEditableWavvInput, parseOwnedWavvId } from "@/lib/waves/editor";
import {
  MAX_WAVV_TAG_LENGTH,
  MAX_WAVV_TAGS,
  MAX_WAVV_TITLE_LENGTH,
} from "@/lib/waves/editor";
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
  const locale = readActionLocale(formData);
  const user = await getCurrentUser();

  if (!user) {
    return {
      status: "error",
      message: translate(locale, "account.action.sessionExpired"),
    };
  }

  const input = parseEditableWavvInput(formData);

  if (!input.ok) {
    return {
      status: "error",
      message: localizeEditorMessage(input.message, locale),
    };
  }

  try {
    const wavv = await updateAccountWavv(user.id, input.data);
    invalidateWavvPages(wavv.slug);

    return {
      status: "success",
      message: translate(locale, "account.action.updated"),
    };
  } catch (error) {
    if (error instanceof AccountWavvNotFoundError) {
      return {
        status: "error",
        message: translate(locale, "account.action.notFound"),
      };
    }

    console.error("Account Wavv update failed", {
      wavvId: input.data.wavvId,
    });
    return {
      status: "error",
      message: translate(locale, "account.action.updateFailed"),
    };
  }
}

export async function removeAccountWavv(
  _previousState: AccountWavvActionState,
  formData: FormData,
): Promise<AccountWavvActionState> {
  const locale = readActionLocale(formData);
  const user = await getCurrentUser();

  if (!user) {
    return {
      status: "error",
      message: translate(locale, "account.action.sessionExpired"),
    };
  }

  const parsedWavvId = parseOwnedWavvId(formData);

  if (!parsedWavvId.success) {
    return {
      status: "error",
      message: translate(locale, "account.action.chooseDelete"),
    };
  }

  try {
    const wavv = await deleteAccountWavv(user.id, parsedWavvId.data);
    invalidateWavvPages(wavv.slug);

    return {
      status: "success",
      message: translate(locale, "account.action.deleted"),
    };
  } catch (error) {
    if (error instanceof AccountWavvNotFoundError) {
      return {
        status: "error",
        message: translate(locale, "account.action.notFound"),
      };
    }

    console.error("Account Wavv deletion failed", {
      wavvId: parsedWavvId.data,
    });
    return {
      status: "error",
      message: translate(locale, "account.action.deleteFailed"),
    };
  }
}

function readActionLocale(formData: FormData): Locale {
  const value = formData.get("locale");
  return isLocale(value) ? value : defaultLocale;
}

function localizeEditorMessage(message: string, locale: Locale) {
  if (message === "Add a title before saving.") {
    return translate(locale, "account.action.addTitle");
  }
  if (message.startsWith("Keep the title under")) {
    return translate(locale, "account.action.titleLength", {
      count: MAX_WAVV_TITLE_LENGTH,
    });
  }
  if (message.startsWith("Keep each tag under")) {
    return translate(locale, "account.action.tagLength", {
      count: MAX_WAVV_TAG_LENGTH,
    });
  }
  if (message.startsWith("Use no more than")) {
    return translate(locale, "account.action.tagCount", {
      count: MAX_WAVV_TAGS,
    });
  }
  return locale === "en"
    ? message
    : translate(locale, "account.action.details");
}

function invalidateWavvPages(slug: string) {
  updateTag(HOMEPAGE_WAVVS_CACHE_TAG);
  updateTag(wavvDetailCacheTag(slug));
  revalidatePath("/");
  revalidatePath("/account");
  revalidatePath("/search");
  revalidatePath(`/wavvs/${slug}`);
}
