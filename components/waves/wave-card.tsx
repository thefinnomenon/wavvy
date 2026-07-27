import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import type { Wavv } from "@/lib/waves/types";

type WavvCardProps = {
  wave: Wavv;
};

export function WavvCard({ wave }: WavvCardProps) {
  return <WavvCoverCard wave={wave} href={`/wavvs/${wave.slug}`} />;
}
