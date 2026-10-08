import Link from "next/link";

import { lockAdmin, unlockAdmin } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasAdminAccess } from "@/server/services/admin-access";

export async function AdminShell({ children }: { children: React.ReactNode }) {
  const isUnlocked = await hasAdminAccess();

  if (!isUnlocked) {
    return (
      <main className="mx-auto grid min-h-screen w-full max-w-md content-center gap-6 px-4 py-10 sm:px-6">
        <div>
          <h1 className="text-foreground mt-2 text-4xl font-black tracking-normal">
            Admin password
          </h1>
          <p className="text-muted-foreground mt-3 leading-7">
            Enter the admin password to manage Wavvs and view analytics.
          </p>
        </div>
        <form
          action={unlockAdmin}
          className="border-border bg-card text-card-foreground grid gap-3 rounded-[8px] border p-4 shadow-sm"
        >
          <label className="text-card-foreground grid gap-2 text-sm font-bold">
            Password
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <Button type="submit">Unlock admin</Button>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-6xl content-start gap-6 px-4 py-8 sm:px-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm font-black">
        {[
          ["/admin", "Analytics"],
          ["/admin/upload", "Upload"],
          ["/admin/wavvs", "Wavvs"],
        ].map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="border-border bg-card text-card-foreground hover:bg-muted rounded-full border px-3 py-2 transition-colors"
          >
            {label}
          </Link>
        ))}
        <form action={lockAdmin}>
          <button
            type="submit"
            className="border-border bg-card text-muted-foreground hover:bg-muted cursor-pointer rounded-full border px-3 py-2 transition-colors"
          >
            Lock
          </button>
        </form>
      </nav>
      {children}
    </main>
  );
}
