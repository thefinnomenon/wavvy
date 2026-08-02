import { describe, expect, it } from "vitest";

import { buildSubmissionStatus } from "@/server/services/submission-status";

describe("submission processing status", () => {
  it("waits for the worker without exposing phase progress", () => {
    expect(
      buildSubmissionStatus({
        id: "sub_1",
        status: "PROCESSING",
        submittedTitle: "Reaction",
        wavv: null,
      }),
    ).toMatchObject({
      state: "processing",
    });
  });

  it("only completes when a published Wavv exists", () => {
    expect(
      buildSubmissionStatus({
        id: "sub_1",
        status: "PUBLISHED",
        submittedTitle: "Reaction",
        wavv: {
          slug: "reaction",
          title: "Reaction",
          status: "PUBLISHED",
        },
      }),
    ).toMatchObject({
      state: "completed",
      wavv: { url: "/wavvs/reaction" },
    });
  });

  it("returns an actionable failure state", () => {
    expect(
      buildSubmissionStatus({
        id: "sub_1",
        status: "PROCESSING_FAILED",
        submittedTitle: "Reaction",
        wavv: null,
      }),
    ).toMatchObject({
      state: "failed",
    });
  });
});
