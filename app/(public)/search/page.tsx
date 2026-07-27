import { demoCategories } from "@/data/demo-waves";
import { SearchForm } from "@/components/search/search-form";
import { SiteHeader } from "@/components/layout/site-header";
import { WavvGrid } from "@/components/waves/wave-grid";
import { searchWavvs } from "@/lib/search/wave-search";

type SearchPageProps = {
  searchParams: Promise<{
    q?: string;
    category?: string;
    cursor?: string;
  }>;
};

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const result = await searchWavvs({
    query: params.q ?? "",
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
            Search Wavvs
          </h1>
          <SearchForm defaultQuery={params.q ?? ""} />
          <p className="text-sm font-semibold text-[#635c54]">
            {result.total} result{result.total === 1 ? "" : "s"}
            {category ? ` in ${category.name}` : ""}
          </p>
        </section>
        <WavvGrid waves={result.waves} />
      </main>
    </>
  );
}
