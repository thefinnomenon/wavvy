import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminPage() {
  return (
    <AdminShell>
      <h1 className="text-foreground text-4xl font-black tracking-normal">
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
            className="border-border bg-card text-card-foreground rounded-[8px] border p-5"
          >
            <p className="text-muted-foreground text-sm font-black">{label}</p>
            <p className="mt-2 text-4xl font-black text-[#ec4b36]">{value}</p>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
