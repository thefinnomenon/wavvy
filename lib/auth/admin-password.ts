import { createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

import { serverEnv } from "@/lib/env/server";

const ADMIN_ACCESS_COOKIE = "wavvy_admin_access";
const DEFAULT_ADMIN_PASSWORD = "password";

export function getAdminPassword() {
  return (
    serverEnv.ADMIN_PASSWORD ??
    (process.env.NODE_ENV === "production" ? undefined : DEFAULT_ADMIN_PASSWORD)
  );
}

export function isAdminPasswordEnabled() {
  return Boolean(getAdminPassword());
}

export function validateAdminPassword(password: string) {
  const expected = getAdminPassword();
  if (!expected) return false;
  const candidateBuffer = Buffer.from(password);
  const expectedBuffer = Buffer.from(expected);

  return (
    candidateBuffer.length === expectedBuffer.length &&
    timingSafeEqual(candidateBuffer, expectedBuffer)
  );
}

export async function hasAdminPasswordAccess() {
  if (!isAdminPasswordEnabled()) return false;
  const cookieStore = await cookies();

  return cookieStore.get(ADMIN_ACCESS_COOKIE)?.value === adminCookieValue();
}

export function requestHasAdminPasswordAccess(request: Request) {
  if (!isAdminPasswordEnabled()) return false;
  const cookieHeader = request.headers.get("cookie");

  if (!cookieHeader) {
    return false;
  }

  return cookieHeader
    .split(";")
    .map((cookie) => cookie.trim())
    .some(
      (cookie) => cookie === `${ADMIN_ACCESS_COOKIE}=${adminCookieValue()}`,
    );
}

export async function setAdminPasswordAccess() {
  if (!isAdminPasswordEnabled())
    throw new Error("ADMIN_PASSWORD must be configured.");
  const cookieStore = await cookies();

  cookieStore.set(ADMIN_ACCESS_COOKIE, adminCookieValue(), {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}

export async function clearAdminPasswordAccess() {
  const cookieStore = await cookies();

  cookieStore.delete(ADMIN_ACCESS_COOKIE);
}

function adminCookieValue() {
  return createHash("sha256")
    .update(`wavvy-admin:${getAdminPassword()}`)
    .digest("hex");
}
