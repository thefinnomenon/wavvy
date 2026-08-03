import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import type { WavvDetailData } from "@/lib/waves/types";

type WavvDetailProps = {
  wave: WavvDetailData;
};

export function WavvDetail({ wave }: WavvDetailProps) {
  return (
    <section className="mx-auto grid w-full max-w-4xl gap-6 pt-5 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:items-start md:gap-10 md:pt-10">
      <WavvCoverCard
        wave={wave}
        className="mx-auto w-full max-w-sm md:mx-0"
        imageSizes="(max-width: 767px) calc(100vw - 2rem), 352px"
        eagerImage
      />

      <div className="min-w-0 text-center md:text-left">
        <h1 className="text-foreground text-4xl leading-tight font-black tracking-normal break-words sm:text-5xl">
          {wave.title}
        </h1>

        {wave.tags.length > 0 ? (
          <div className="mt-5 flex flex-wrap justify-center gap-2 md:justify-start">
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
      </div>
    </section>
  );
}
