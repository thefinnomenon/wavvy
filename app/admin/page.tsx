import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminPage() {
  return (
    <AdminShell>
      <h1 className="text-4xl font-black tracking-normal text-[#2f2c28]">
        Admin dashboard
      </h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Pending review", "1"],
          ["Processing", "2"],
          ["Failed processing", "1"],
          ["Published Wavvs", "6"],
          ["Possible duplicates", "1"],
          ["Recent imports", "1"],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-[8px] border border-[#e2dbd0] bg-white p-5"
          >
            <p className="text-sm font-black text-[#635c54]">{label}</p>
            <p className="mt-2 text-4xl font-black text-[#ec4b36]">{value}</p>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
