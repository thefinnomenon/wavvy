import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SiteHeader } from "@/components/layout/site-header";
import { WavvDetail } from "@/components/waves/wave-detail";
import { getServerTranslator } from "@/lib/i18n/server";
import { getWavvBySlug } from "@/server/repositories/waves";

type WavvPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: WavvPageProps): Promise<Metadata> {
  const { locale, t } = await getServerTranslator();
  const { slug } = await params;
  const wave = await getWavvBySlug(slug, locale);

  if (!wave) {
    return {
      title: t("wavv.notFound"),
    };
  }

  return {
    title: `${wave.title} | Wavvy`,
    description: wave.description ?? t("wavv.shareDescription"),
    openGraph: {
      title: `${wave.title} | Wavvy`,
      description: wave.description ?? t("wavv.shareDescription"),
      type: "music.song",
      images: wave.imageUrl ? [wave.imageUrl] : undefined,
    },
  };
}

export default async function WavvPage({ params }: WavvPageProps) {
  const { locale } = await getServerTranslator();
  const { slug } = await params;
  const wave = await getWavvBySlug(slug, locale);

  if (!wave) {
    notFound();
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-screen w-full max-w-6xl px-4 pb-12 sm:px-6">
        <WavvDetail wave={wave} />
      </main>
    </>
  );
}
