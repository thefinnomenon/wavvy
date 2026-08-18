"use client";

import { WavvCard } from "@/components/waves/wave-card";
import { useI18n } from "@/components/i18n/locale-provider";
import type { WavvCardData } from "@/lib/waves/types";

type WavvGridProps = {
  waves: WavvCardData[];
};

export function WavvGrid({ waves }: WavvGridProps) {
  const { t } = useI18n();

  if (waves.length === 0) {
    return (
      <div className="rounded-[8px] border border-dashed border-[#d8cec0] bg-white p-8 text-center">
        <p className="text-lg font-black text-[#2f2c28]">{t("search.empty")}</p>
        <p className="mt-2 text-sm text-[#635c54]">{t("search.try")}</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {waves.map((wave, index) => (
        <WavvCard key={wave.id} wave={wave} eagerImage={index === 0} />
      ))}
    </div>
  );
}
