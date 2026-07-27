import Link from "next/link";

import { demoCategories } from "@/data/demo-waves";
import { SearchForm } from "@/components/search/search-form";
import { SiteHeader } from "@/components/layout/site-header";
import { WavvGrid } from "@/components/waves/wave-grid";
import { searchWavvs } from "@/lib/search/wave-search";

export default async function Home() {
  const featured = await searchWavvs({ limit: 12 });

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-screen w-full max-w-6xl gap-8 px-4 pb-12 sm:px-6">
        <section className="grid gap-5 pt-4">
          <div className="max-w-3xl">
            <p className="text-sm font-black text-[#13ac87]">
              Shareable reaction audio
            </p>
            <h1 className="mt-2 text-5xl leading-tight font-black tracking-normal text-[#2f2c28] sm:text-6xl">
              Find the perfect Wavv.
            </h1>
            <p className="mt-4 max-w-2xl text-lg leading-8 text-[#635c54]">
              Search, preview, and share short audio reactions as audio or video
              files into WhatsApp, iMessage, Instagram, Telegram, and Messenger.
            </p>
          </div>
          <SearchForm />
        </section>

        <section className="grid gap-3">
          <h2 className="text-lg font-black text-[#2f2c28]">Categories</h2>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {demoCategories.map((category) => (
              <Link
                key={category.slug}
                href={`/search?category=${category.slug}`}
                className="rounded-full border border-[#e2dbd0] bg-white px-4 py-2 text-sm font-black whitespace-nowrap text-[#2f2c28]"
              >
                {category.name}
              </Link>
            ))}
          </div>
        </section>

        <section className="grid gap-4">
          <div>
            <h2 className="text-2xl font-black tracking-normal text-[#2f2c28]">
              Featured Wavvs
            </h2>
            <p className="mt-1 text-sm text-[#635c54]">
              Showing {featured.total} published demo Wavvs from the{" "}
              {featured.source} source.
            </p>
          </div>
          <WavvGrid waves={featured.waves} />
        </section>
      </main>
    </>
  );
}
