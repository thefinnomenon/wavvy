import { PrismaClient } from "@prisma/client";

import { isDatabaseConfigured } from "@/lib/env/server";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};
const shouldLogQueries =
  process.env.NODE_ENV === "development" && process.env.WAVVY_WORKER !== "1";

export const prisma =
  globalForPrisma.prisma ??
  (isDatabaseConfigured()
    ? new PrismaClient({
        log: shouldLogQueries ? ["query", "error", "warn"] : ["error"],
      })
    : null);

if (process.env.NODE_ENV !== "production" && prisma) {
  globalForPrisma.prisma = prisma;
}

export function requirePrisma() {
  if (!prisma) {
    throw new Error("DATABASE_URL is required for this operation.");
  }

  return prisma;
}
