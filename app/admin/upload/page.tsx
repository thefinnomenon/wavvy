import { InternalUploadForm } from "@/components/admin/internal-upload-form";
import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminUploadPage() {
  return (
    <AdminShell>
      <div>
        <h1 className="text-4xl font-black tracking-normal text-foreground">
          Internal upload
        </h1>
      </div>
      <InternalUploadForm />
    </AdminShell>
  );
}
