import { NextResponse } from "next/server";
import { z } from "zod";

import { getOwnedSubmissionStatus } from "@/server/services/submission-status";
import { getUploadActorForRequest } from "@/server/services/upload-access";

type RouteContext = {
  params: Promise<{
    submissionId: string;
  }>;
};

const submissionIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

export async function GET(request: Request, context: RouteContext) {
  const user = await getUploadActorForRequest(request);

  if (!user) {
    return NextResponse.json(
      { message: "Sign in to check this submission." },
      { status: 401 },
    );
  }

  const parsedId = submissionIdSchema.safeParse(
    (await context.params).submissionId,
  );

  if (!parsedId.success) {
    return NextResponse.json(
      { message: "Submission was not found." },
      { status: 404 },
    );
  }

  const status = await getOwnedSubmissionStatus(user.id, parsedId.data);

  if (!status) {
    return NextResponse.json(
      { message: "Submission was not found." },
      { status: 404 },
    );
  }

  return NextResponse.json(status, {
    headers: {
      "cache-control": "private, no-store",
    },
  });
}
