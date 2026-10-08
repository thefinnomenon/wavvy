import { demoCategories } from "@/data/demo-waves";
import { SearchForm } from "@/components/search/search-form";
import { SiteHeader } from "@/components/layout/site-header";
import { SearchResults } from "@/components/search/search-results";
import { getServerTranslator } from "@/lib/i18n/server";
import { categoryName } from "@/lib/i18n/dictionaries";
import { searchWavvs } from "@/lib/search/wave-search";

type SearchPageProps = {
  searchParams: Promise<{
    q?: string;
    category?: string;
    cursor?: string;
  }>;
};

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const { locale, t } = await getServerTranslator();
  const params = await searchParams;
  const query = (params.q ?? "").slice(0, 120);
  const result = await searchWavvs({
    query,
    categorySlug: params.category,
    cursor: params.cursor,
  });
  const category = demoCategories.find((item) => item.slug === params.category);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-screen w-full max-w-6xl gap-6 px-4 pb-12 sm:px-6">
        <section className="grid gap-4 pt-4">
          <h1 className="text-4xl font-black tracking-normal text-[#2f2c28]">
            {t("search.title")}
          </h1>
          <SearchForm defaultQuery={params.q ?? ""} />
          <p className="text-sm font-semibold text-[#635c54]">
            {t(result.total === 1 ? "search.result" : "search.results", {
              count: result.total,
            })}
            {category
              ? t("search.inCategory", {
                  category: categoryName(locale, category.slug, category.name),
                })
              : ""}
          </p>
        </section>
        <SearchResults
          key={`${query}:${params.category ?? ""}:${params.cursor ?? ""}`}
          initial={result}
          query={query}
          category={params.category}
        />
      </main>
    </>
  );
}
