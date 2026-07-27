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
          <p className="text-sm font-black text-[#13ac87]">Internal tools</p>
          <h1 className="mt-2 text-4xl font-black tracking-normal text-foreground">
            Admin password
          </h1>
          <p className="mt-3 leading-7 text-muted-foreground">
            Enter the temporary admin password to use ingestion and review tools
            without signing in.
          </p>
        </div>
        <form
          action={unlockAdmin}
          className="grid gap-3 rounded-[8px] border border-border bg-card p-4 text-card-foreground shadow-sm"
        >
          <label className="grid gap-2 text-sm font-bold text-card-foreground">
            Password
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <Button type="submit">
            Unlock admin
          </Button>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-6xl content-start gap-6 px-4 py-8 sm:px-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm font-black">
        {[
          ["/admin", "Dashboard"],
          ["/admin/upload", "Upload"],
          ["/admin/wavvs", "Wavvs"],
          ["/admin/submissions", "Submissions"],
          ["/admin/imports", "Imports"],
          ["/admin/review", "Review"],
          ["/admin/categories", "Categories"],
          ["/admin/tags", "Tags"],
          ["/admin/jobs", "Jobs"],
        ].map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="rounded-full border border-border bg-card px-3 py-2 text-card-foreground transition-colors hover:bg-muted"
          >
            {label}
          </Link>
        ))}
        <form action={lockAdmin}>
          <button
            type="submit"
            className="cursor-pointer rounded-full border border-border bg-card px-3 py-2 text-muted-foreground transition-colors hover:bg-muted"
          >
            Lock
          </button>
        </form>
      </nav>
      {children}
    </main>
  );
}
