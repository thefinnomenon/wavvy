import { auth } from "@/lib/auth/server";
import { getAdminActorForRequest } from "@/server/services/admin-access";

export type UploadActor = {
  id: string;
};

export async function getUploadActorForRequest(
  request: Request,
): Promise<UploadActor | null> {
  try {
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (session?.user) {
      return { id: session.user.id };
    }
  } catch {
    // The temporary admin-password flow remains available in local/dev setups
    // where Better Auth or its database has not been configured yet.
  }

  const admin = await getAdminActorForRequest(request);
  return admin ? { id: admin.id } : null;
}
