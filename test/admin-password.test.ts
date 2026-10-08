import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/lib/env/server", () => ({ serverEnv: {} }));
import {
  getAdminPassword,
  requestHasAdminPasswordAccess,
  validateAdminPassword,
} from "@/lib/auth/admin-password";
afterEach(() => vi.unstubAllEnvs());
it("never accepts the local fallback password in production", () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(getAdminPassword()).toBeUndefined();
  expect(validateAdminPassword("password")).toBe(false);
  expect(requestHasAdminPasswordAccess(new Request("https://wavvy.cc"))).toBe(
    false,
  );
});
it("keeps the local development fallback", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(validateAdminPassword("password")).toBe(true);
});
