import { WavvCard } from "@/components/waves/wave-card";
import type { WavvCardData } from "@/lib/waves/types";

type WavvGridProps = {
  waves: WavvCardData[];
};

export function WavvGrid({ waves }: WavvGridProps) {
  if (waves.length === 0) {
    return (
      <div className="rounded-[8px] border border-dashed border-[#d8cec0] bg-white p-8 text-center">
        <p className="text-lg font-black text-[#2f2c28]">No Wavvs found.</p>
        <p className="mt-2 text-sm text-[#635c54]">
          Try “nao e possivel”, “receba”, or “I’ll be back”.
        </p>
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
