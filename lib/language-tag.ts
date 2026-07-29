import { z } from "zod";

export const languageTagPattern = "^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$";

export const languageTagSchema = z
  .string()
  .trim()
  .min(2)
  .max(35)
  .regex(
    new RegExp(languageTagPattern),
    "Expected a BCP-47 language tag such as en, ja, pt-BR, or zh-Hant.",
  );
