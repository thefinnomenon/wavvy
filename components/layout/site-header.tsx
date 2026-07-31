import Link from "next/link";

import { HeaderActions } from "@/components/auth/header-actions";

export function SiteHeader() {
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
      <Link
        href="/"
        className="text-3xl font-black tracking-normal text-[#ec4b36]"
      >
        Wavvy
      </Link>
      <HeaderActions />
    </header>
  );
}
