import type { User } from "@prisma/client";

import {
  hasAdminPasswordAccess,
  requestHasAdminPasswordAccess,
} from "@/lib/auth/admin-password";
import { requirePrisma } from "@/lib/db/prisma";

const LOCAL_ADMIN_EMAIL = "admin@wavvy.local";

export async function hasAdminAccess() {
  return hasAdminPasswordAccess();
}

export async function getAdminActor() {
  if (!(await hasAdminPasswordAccess())) {
    return null;
  }

  return ensureLocalAdminUser();
}

export async function getAdminActorForRequest(request: Request) {
  if (!requestHasAdminPasswordAccess(request)) {
    return null;
  }

  return ensureLocalAdminUser();
}

async function ensureLocalAdminUser(): Promise<User> {
  const prisma = requirePrisma();

  return prisma.user.upsert({
    where: { email: LOCAL_ADMIN_EMAIL },
    update: {
      emailVerified: true,
      role: "ADMIN",
    },
    create: {
      email: LOCAL_ADMIN_EMAIL,
      emailVerified: true,
      name: "Wavvy Admin",
      role: "ADMIN",
    },
  });
}
