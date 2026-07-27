import { headers } from "next/headers";
import type { UserRole } from "@prisma/client";

import { auth } from "@/lib/auth/server";

export type CurrentUser = {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  role: UserRole;
} | null;

export async function getCurrentUser(): Promise<CurrentUser> {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    const user = session?.user;

    if (!user) {
      return null;
    }

    return {
      id: user.id,
      name: "name" in user ? user.name : null,
      email: "email" in user ? user.email : null,
      image: "image" in user ? user.image : null,
      role: parseRole("role" in user ? user.role : undefined),
    };
  } catch {
    return null;
  }
}

function parseRole(role: unknown): UserRole {
  return role === "ADMIN" || role === "REVIEWER" || role === "USER"
    ? role
    : "USER";
}
