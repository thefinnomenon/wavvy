import { NextResponse } from "next/server";

import { usesDevelopmentMagicLinkFallback } from "@/lib/env/server";
import { takeDevelopmentMagicLink } from "@/server/services/development-magic-link";

export async function GET(request: Request) {
  if (!usesDevelopmentMagicLinkFallback()) {
    return NextResponse.json({ message: "Not found." }, { status: 404 });
  }

  const requestId = new URL(request.url).searchParams.get("requestId");
  const url = requestId ? takeDevelopmentMagicLink(requestId) : null;

  if (!url) {
    return NextResponse.json(
      { message: "The local sign-in link is unavailable or expired." },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }

  return NextResponse.json(
    { url },
    { headers: { "cache-control": "no-store" } },
  );
}
