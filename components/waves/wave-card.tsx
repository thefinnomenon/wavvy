"use client";

import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import { useI18n } from "@/components/i18n/locale-provider";
import type { WavvCardData } from "@/lib/waves/types";

type WavvCardProps = {
  wave: WavvCardData;
  eagerImage?: boolean;
};

export function WavvCard({ wave, eagerImage = false }: WavvCardProps) {
  const { href } = useI18n();
  return (
    <WavvCoverCard
      wave={wave}
      href={href(`/wavvs/${wave.slug}`)}
      eagerImage={eagerImage}
    />
  );
}
