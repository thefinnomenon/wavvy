"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  clearAdminPasswordAccess,
  setAdminPasswordAccess,
  validateAdminPassword,
} from "@/lib/auth/admin-password";

export async function unlockAdmin(formData: FormData) {
  const password = formData.get("password");
  const redirectTarget = await adminRedirectTarget();

  if (typeof password !== "string" || !validateAdminPassword(password)) {
    redirect(withQueryParam(redirectTarget, "error", "invalid-password"));
  }

  await setAdminPasswordAccess();
  redirect(redirectTarget);
}

export async function lockAdmin() {
  await clearAdminPasswordAccess();
  redirect("/admin");
}

async function adminRedirectTarget() {
  const referer = (await headers()).get("referer");

  if (!referer) {
    return "/admin";
  }

  try {
    const parsed = new URL(referer);
    const target = `${parsed.pathname}${parsed.search}`;

    return target.startsWith("/admin") ? target : "/admin";
  } catch {
    return "/admin";
  }
}

function withQueryParam(input: string, key: string, value: string) {
  const parsed = new URL(input, "http://localhost");

  parsed.searchParams.set(key, value);

  return `${parsed.pathname}${parsed.search}`;
}
