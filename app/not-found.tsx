import Link from "next/link";

import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { localePath } from "@/lib/i18n/config";
import { getServerTranslator } from "@/lib/i18n/server";

export default async function NotFound() {
  const { locale, t } = await getServerTranslator();

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-[calc(100vh-84px)] w-full max-w-xl content-center justify-items-start gap-4 px-4 py-12 sm:px-6">
        <p className="text-sm font-black text-[#13ac87]">404</p>
        <h1 className="text-4xl font-black tracking-normal text-[#2f2c28]">
          {t("notFound.title")}
        </h1>
        <p className="text-[#635c54]">{t("notFound.description")}</p>
        <Button asChild>
          <Link href={localePath("/", locale)}>{t("notFound.home")}</Link>
        </Button>
      </main>
    </>
  );
}
