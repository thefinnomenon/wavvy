"use client";

import Link from "next/link";

import { AudioPreviewButton } from "@/components/audio/audio-preview-button";
import { useI18n } from "@/components/i18n/locale-provider";
import { AudioShareButton } from "@/components/sharing/share-buttons";
import { Card } from "@/components/ui/card";
import { WavvArt } from "@/components/waves/wave-art";
import { useShareableMedia } from "@/hooks/use-shareable-media";
import { cn } from "@/lib/utils";
import type { WavvCardData } from "@/lib/waves/types";

type WavvCoverCardProps = {
  wave: WavvCardData;
  href?: string;
  className?: string;
  imageSizes?: string;
  eagerImage?: boolean;
};

export function WavvCoverCard({
  wave,
  href,
  className,
  imageSizes = "(max-width: 639px) calc(100vw - 2rem), (max-width: 1023px) calc(50vw - 2rem), 373px",
  eagerImage = false,
}: WavvCoverCardProps) {
  const { t } = useI18n();
  const media = useShareableMedia({
    audioUrl: wave.audioUrl,
    videoUrl: wave.videoUrl,
  });

  return (
    <Card
      className={cn(
        "group relative aspect-square overflow-hidden bg-[#f7f3ec]",
        className,
      )}
    >
      <WavvArt
        title={wave.title}
        imageUrl={wave.imageUrl}
        sizes={imageSizes}
        loading={eagerImage ? "eager" : "lazy"}
      />

      {href ? (
        <Link
          href={href}
          aria-label={t("wavv.open", { title: wave.title })}
          className="absolute inset-0 z-10 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#ec4b36]"
        />
      ) : null}

      <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/5 transition-colors group-hover:bg-black/10">
        <AudioPreviewButton
          id={href ? wave.id : `detail-${wave.id}`}
          src={wave.audioUrl}
          title={wave.title}
          className="pointer-events-auto"
        />
      </div>

      {href ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/65 via-black/30 to-transparent px-3 pt-10 pr-20 pb-4">
          <p className="truncate text-sm font-bold text-white drop-shadow-sm">
            {wave.title}
          </p>
        </div>
      ) : null}

      <AudioShareButton
        media={media}
        iconOnly
        className="absolute right-3 bottom-3 z-30 h-11 w-11 bg-[#ec4b36] text-white shadow-lg ring-1 ring-black/5 hover:bg-[#d9412e] [&_svg]:-translate-x-px"
      />
    </Card>
  );
}
