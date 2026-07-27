import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminTagsPage() {
  return (
    <AdminShell>
      <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
        <h1 className="text-3xl font-black text-[#2f2c28]">Tags</h1>
        <p className="mt-2 text-[#635c54]">
          Manage normalized tags and aliases.
        </p>
      </section>
    </AdminShell>
  );
}
