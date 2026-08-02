import { z } from "zod";

export const MAX_WAVV_TITLE_LENGTH = 120;
export const MAX_WAVV_TAG_LENGTH = 32;
export const MAX_WAVV_TAGS = 12;

const wavvIdSchema = z.string().trim().min(1);
const titleSchema = z
  .string()
  .trim()
  .min(1, "Add a title before saving.")
  .max(
    MAX_WAVV_TITLE_LENGTH,
    `Keep the title under ${MAX_WAVV_TITLE_LENGTH} characters.`,
  );

export type EditableWavvInput = {
  wavvId: string;
  title: string;
  tags: string[];
};

export type EditableWavvInputResult =
  { ok: true; data: EditableWavvInput } | { ok: false; message: string };

export function ownedWavvWhere(userId: string, wavvId: string) {
  return {
    id: wavvId,
    uploaderId: userId,
  } as const;
}

export function uniqueWavvObjectKeys(keys: Array<string | null | undefined>) {
  return [...new Set(keys.filter((key): key is string => Boolean(key)))];
}

export function parseEditableWavvInput(
  formData: FormData,
): EditableWavvInputResult {
  const wavvId = readFormString(formData, "wavvId");
  const title = readFormString(formData, "title");
  const rawTags = readFormString(formData, "tags")
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);
  const invalidTag = rawTags.find((tag) => tag.length > MAX_WAVV_TAG_LENGTH);

  if (invalidTag) {
    return {
      ok: false,
      message: `Keep each tag under ${MAX_WAVV_TAG_LENGTH} characters.`,
    };
  }

  const tags = [...new Set(rawTags)];

  if (tags.length > MAX_WAVV_TAGS) {
    return {
      ok: false,
      message: `Use no more than ${MAX_WAVV_TAGS} tags.`,
    };
  }

  const parsed = z
    .object({
      wavvId: wavvIdSchema,
      title: titleSchema,
      tags: z.array(z.string()),
    })
    .safeParse({ wavvId, title, tags });

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the Wavv details.",
    };
  }

  return { ok: true, data: parsed.data };
}

export function parseOwnedWavvId(formData: FormData) {
  return wavvIdSchema.safeParse(readFormString(formData, "wavvId"));
}

function readFormString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}
