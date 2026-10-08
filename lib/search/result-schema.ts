import { z } from "zod";
export const searchResultSchema = z.object({
  waves: z
    .array(
      z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        imageUrl: z.string().optional(),
        audioUrl: z.string(),
        videoUrl: z.string().optional(),
      }),
    )
    .max(24),
  nextCursor: z.string().nullable(),
  total: z.number().int().nonnegative(),
  source: z.enum(["database", "demo"]),
});
export function appendSearchPage<T extends { id: string }>(
  current: T[],
  next: T[],
) {
  const ids = new Set(current.map((item) => item.id));
  return [
    ...current,
    ...next.filter((item) => {
      if (ids.has(item.id)) return false;
      ids.add(item.id);
      return true;
    }),
  ];
}
