import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import type { WavvDetailData } from "@/lib/waves/types";

type WavvDetailProps = {
  wave: WavvDetailData;
};

export function WavvDetail({ wave }: WavvDetailProps) {
  return (
    <section className="mx-auto grid w-full max-w-xl gap-4 pt-4">
      <WavvCoverCard wave={wave} />

      {wave.tags.length > 0 ? (
        <div className="flex flex-wrap justify-center gap-2">
          {wave.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-[#f7f3ec] px-3 py-1 text-xs font-bold text-[#635c54]"
            >
              {tag}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
