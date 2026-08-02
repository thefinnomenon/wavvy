import { describe, expect, it } from "vitest";

import {
  rememberDevelopmentMagicLink,
  takeDevelopmentMagicLink,
} from "@/server/services/development-magic-link";

describe("development magic links", () => {
  it("returns a remembered link once", () => {
    const requestId = crypto.randomUUID();
    const url =
      "http://localhost:3000/api/auth/magic-link/verify?token=test-token";

    expect(rememberDevelopmentMagicLink({ requestId, url })).toBe(true);
    expect(takeDevelopmentMagicLink(requestId)).toBe(url);
    expect(takeDevelopmentMagicLink(requestId)).toBeNull();
  });

  it("rejects untrusted request identifiers", () => {
    expect(
      rememberDevelopmentMagicLink({
        requestId: "guessable",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=test",
      }),
    ).toBe(false);
    expect(takeDevelopmentMagicLink("guessable")).toBeNull();
  });
});
