import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminCategoriesPage() {
  return (
    <AdminShell>
      <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
        <h1 className="text-3xl font-black text-[#2f2c28]">Categories</h1>
        <p className="mt-2 text-[#635c54]">
          Manage searchable category records.
        </p>
      </section>
    </AdminShell>
  );
}
