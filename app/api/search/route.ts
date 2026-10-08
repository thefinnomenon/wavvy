import { NextResponse } from "next/server";
import { z } from "zod";
import { searchWavvs } from "@/lib/search/wave-search";
const querySchema = z.object({
  q: z.string().max(120).default(""),
  category: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(80)
    .optional(),
  cursor: z.string().min(1).max(128).optional(),
});
export async function GET(request: Request) {
  const query = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success)
    return NextResponse.json({ message: "Invalid search." }, { status: 400 });
  try {
    return NextResponse.json(
      await searchWavvs({
        query: query.data.q,
        categorySlug: query.data.category,
        cursor: query.data.cursor,
        includeTotal: false,
      }),
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch {
    console.error("Search page fetch failed");
    return NextResponse.json(
      { message: "Could not load more sounds. Please try again." },
      { status: 503 },
    );
  }
}
