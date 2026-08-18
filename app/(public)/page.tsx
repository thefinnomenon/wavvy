import Link from "next/link";
import { Sparkles } from "lucide-react";

import { demoCategories } from "@/data/demo-waves";
import { SearchForm } from "@/components/search/search-form";
import { SiteHeader } from "@/components/layout/site-header";
import { WavvGrid } from "@/components/waves/wave-grid";
import { isVoiceGenerationEnabled } from "@/lib/env/server";
import { localePath } from "@/lib/i18n/config";
import { categoryName } from "@/lib/i18n/dictionaries";
import { getServerTranslator } from "@/lib/i18n/server";
import { getHomepageWavvs } from "@/server/repositories/waves";

export const revalidate = 86400;

export default async function Home() {
  const { locale, t } = await getServerTranslator();
  const featured = await getHomepageWavvs();

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-screen w-full max-w-6xl gap-8 px-4 pb-12 sm:px-6">
        <section className="grid gap-5 pt-4">
          <div className="max-w-3xl">
            <p className="text-sm font-black text-[#13ac87]">
              {t("home.eyebrow")}
            </p>
            <h1 className="mt-2 text-5xl leading-tight font-black tracking-normal text-[#2f2c28] sm:text-6xl">
              {t("home.title")}
            </h1>
            <p className="mt-4 max-w-2xl text-lg leading-8 text-[#635c54]">
              {t("home.description")}
            </p>
          </div>
          <SearchForm />
          {isVoiceGenerationEnabled() ? (
            <div>
              <Link
                href={localePath("/voice", locale)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ec4b36] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#d9402e]"
              >
                <Sparkles className="h-4 w-4" />
                {t("home.voiceCta")}
              </Link>
            </div>
          ) : null}
        </section>

        <section className="grid gap-3">
          <h2 className="text-lg font-black text-[#2f2c28]">
            {t("home.categories")}
          </h2>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {demoCategories.map((category) => (
              <Link
                key={category.slug}
                href={localePath(`/search?category=${category.slug}`, locale)}
                className="rounded-full border border-[#e2dbd0] bg-white px-4 py-2 text-sm font-black whitespace-nowrap text-[#2f2c28]"
              >
                {categoryName(locale, category.slug, category.name)}
              </Link>
            ))}
          </div>
        </section>

        <section className="grid gap-4">
          <div>
            <h2 className="text-2xl font-black tracking-normal text-[#2f2c28]">
              {t("home.popular")}
            </h2>
            <p className="mt-1 text-sm text-[#635c54]">
              {t("home.count", {
                count: featured.total.toLocaleString(locale),
              })}
            </p>
          </div>
          <WavvGrid waves={featured.waves} />
        </section>
      </main>
    </>
  );
}
