import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import type { WavvCardData } from "@/lib/waves/types";

type WavvCardProps = {
  wave: WavvCardData;
};

export function WavvCard({ wave }: WavvCardProps) {
  return <WavvCoverCard wave={wave} href={`/wavvs/${wave.slug}`} />;
}
