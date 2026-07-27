import { normalizeSearch } from "@/lib/normalize-search";

export function slugify(input: string) {
  return normalizeSearch(input)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
