import Link from "next/link";
import { z } from "zod";
import { AdminShell } from "@/components/admin/admin-shell";
import { AccountWavvEditor } from "@/components/account/account-wavvs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasAdminAccess } from "@/server/services/admin-access";
import { getAdminWavvs } from "@/server/services/admin-wavvs";
export default async function AdminWavvsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; cursor?: string }>;
}) {
  if (!(await hasAdminAccess()))
    return (
      <AdminShell>
        <></>
      </AdminShell>
    );
  const params = await searchParams;
  const query = (params.q ?? "").slice(0, 120);
  const parsed = z
    .enum([
      "DRAFT",
      "READY_FOR_REVIEW",
      "APPROVED",
      "PUBLISHED",
      "REJECTED",
      "ARCHIVED",
    ])
    .safeParse(params.status);
  const page = await getAdminWavvs(
    query,
    parsed.success ? parsed.data : undefined,
    params.cursor?.slice(0, 128),
  );
  const next = new URLSearchParams({
    q: query,
    ...(parsed.success ? { status: parsed.data } : {}),
    ...(page.nextCursor ? { cursor: page.nextCursor } : {}),
  });
  return (
    <AdminShell>
      <h1 className="text-foreground text-3xl font-black">Manage Wavvs</h1>
      <form className="flex flex-wrap gap-3" action="/admin/wavvs">
        <label className="min-w-48 flex-1">
          <span className="sr-only">Search Wavvs</span>
          <Input name="q" defaultValue={query} placeholder="Search by title" />
        </label>
        <label>
          <span className="sr-only">Status filter</span>
          <select
            name="status"
            defaultValue={parsed.success ? parsed.data : ""}
            className="border-border bg-card h-10 rounded-md border px-3"
          >
            <option value="">All statuses</option>
            {[
              "DRAFT",
              "READY_FOR_REVIEW",
              "APPROVED",
              "PUBLISHED",
              "REJECTED",
              "ARCHIVED",
            ].map((status) => (
              <option key={status} value={status}>
                {status.toLowerCase().replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <Button>Search</Button>
      </form>
      <div className="grid gap-4">
        {page.wavvs.map((wavv) => (
          <AccountWavvEditor
            key={`${wavv.id}-${wavv.title}-${wavv.status}-${wavv.tags.join(",")}`}
            wavv={wavv}
            eagerImage={false}
            admin
          />
        ))}
      </div>
      {!page.wavvs.length ? <p>No Wavvs match these filters.</p> : null}
      <nav className="flex justify-between gap-3" aria-label="Wavv pages">
        {params.cursor ? (
          <Button asChild variant="outline">
            <Link
              href={`/admin/wavvs?${new URLSearchParams({ q: query, ...(parsed.success ? { status: parsed.data } : {}) })}`}
            >
              First page
            </Link>
          </Button>
        ) : (
          <span />
        )}
        {page.nextCursor ? (
          <Button asChild variant="outline">
            <Link href={`/admin/wavvs?${next}`}>Next page</Link>
          </Button>
        ) : null}
      </nav>
    </AdminShell>
  );
}
