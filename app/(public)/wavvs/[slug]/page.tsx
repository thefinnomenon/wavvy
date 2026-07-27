import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SiteHeader } from "@/components/layout/site-header";
import { WavvDetail } from "@/components/waves/wave-detail";
import { getDemoWavvSlugs } from "@/data/demo-waves";
import { getWavvBySlug } from "@/server/repositories/waves";

type WavvPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

export function generateStaticParams() {
  return getDemoWavvSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: WavvPageProps): Promise<Metadata> {
  const { slug } = await params;
  const wave = await getWavvBySlug(slug);

  if (!wave) {
    return {
      title: "Wavv not found | Wavvy",
    };
  }

  return {
    title: `${wave.title} | Wavvy`,
    description: wave.description ?? wave.transcript ?? "Share this Wavv.",
    openGraph: {
      title: `${wave.title} | Wavvy`,
      description: wave.description ?? wave.transcript ?? "Share this Wavv.",
      type: "music.song",
      images: wave.imageUrl ? [wave.imageUrl] : undefined,
    },
  };
}

export default async function WavvPage({ params }: WavvPageProps) {
  const { slug } = await params;
  const wave = await getWavvBySlug(slug);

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
