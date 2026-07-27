import Link from "next/link";

import { lockAdmin, unlockAdmin } from "@/app/admin/actions";
import { hasAdminAccess } from "@/server/services/admin-access";

export async function AdminShell({ children }: { children: React.ReactNode }) {
  const isUnlocked = await hasAdminAccess();

  if (!isUnlocked) {
    return (
      <main className="mx-auto grid min-h-screen w-full max-w-md content-center gap-6 px-4 py-10 sm:px-6">
        <div>
          <p className="text-sm font-black text-[#13ac87]">Internal tools</p>
          <h1 className="mt-2 text-4xl font-black tracking-normal text-[#2f2c28]">
            Admin password
          </h1>
          <p className="mt-3 leading-7 text-[#635c54]">
            Enter the temporary admin password to use ingestion and review tools
            without signing in.
          </p>
        </div>
        <form
          action={unlockAdmin}
          className="grid gap-3 rounded-[8px] border border-[#e2dbd0] bg-white p-4 shadow-sm"
        >
          <label className="grid gap-2 text-sm font-bold text-[#2f2c28]">
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              className="flex min-h-12 w-full rounded-2xl border border-[#e2dbd0] bg-white px-4 py-3 text-base text-[#1e1c19] shadow-sm transition outline-none focus:border-[#ec4b36] focus:ring-2 focus:ring-[#ec4b36]/20"
              required
            />
          </label>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#ec4b36] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#d83f2f] focus-visible:ring-2 focus-visible:ring-[#ec4b36] focus-visible:outline-none"
          >
            Unlock admin
          </button>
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
            className="rounded-full border border-[#e2dbd0] bg-white px-3 py-2 text-[#2f2c28]"
          >
            {label}
          </Link>
        ))}
        <form action={lockAdmin}>
          <button
            type="submit"
            className="rounded-full border border-[#e2dbd0] bg-white px-3 py-2 text-[#635c54]"
          >
            Lock
          </button>
        </form>
      </nav>
      {children}
    </main>
  );
}
