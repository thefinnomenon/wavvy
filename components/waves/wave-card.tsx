import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import type { WavvCardData } from "@/lib/waves/types";

type WavvCardProps = {
  wave: WavvCardData;
  eagerImage?: boolean;
};

export function WavvCard({ wave, eagerImage = false }: WavvCardProps) {
  return (
    <WavvCoverCard
      wave={wave}
      href={`/wavvs/${wave.slug}`}
      eagerImage={eagerImage}
    />
  );
}
