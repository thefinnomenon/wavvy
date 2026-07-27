import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminWavvsPage() {
  return (
    <AdminShell>
      <AdminSection title="Wavvs" />
    </AdminShell>
  );
}

function AdminSection({ title }: { title: string }) {
  return (
    <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
      <h1 className="text-3xl font-black text-[#2f2c28]">{title}</h1>
      <p className="mt-2 text-[#635c54]">
        Database-backed management UI scaffold. Wire CRUD actions after Prisma
        Postgres and role provisioning are configured.
      </p>
    </section>
  );
}
