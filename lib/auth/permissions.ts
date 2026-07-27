import type { UserRole } from "@prisma/client";

const roleRank = {
  USER: 0,
  REVIEWER: 1,
  ADMIN: 2,
} satisfies Record<UserRole, number>;

export function hasRole(role: UserRole | null | undefined, required: UserRole) {
  if (!role) {
    return false;
  }

  return roleRank[role] >= roleRank[required];
}

export function canAccessAdmin(role: UserRole | null | undefined) {
  return hasRole(role, "REVIEWER");
}

export function canPublishWavvs(role: UserRole | null | undefined) {
  return hasRole(role, "ADMIN");
}
