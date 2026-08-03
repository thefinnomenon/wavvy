import Image from "next/image";
import { AudioLines } from "lucide-react";

import { cn } from "@/lib/utils";

type WavvArtProps = {
  title: string;
  imageUrl?: string;
  className?: string;
  sizes?: string;
  loading?: "eager" | "lazy";
};

export function WavvArt({
  title,
  imageUrl,
  className,
  sizes = "100vw",
  loading = "lazy",
}: WavvArtProps) {
  if (imageUrl) {
    return (
      <div className={cn("relative h-full w-full overflow-hidden", className)}>
        <Image
          src={imageUrl}
          alt={`Artwork for ${title}`}
          fill
          sizes={sizes}
          loading={loading}
          className="object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-3 bg-[#ec4b36] text-white",
        className,
      )}
      aria-label={`Placeholder artwork for ${title}`}
      role="img"
    >
      <AudioLines size={42} strokeWidth={2.4} />
      <div className="flex h-10 items-end gap-1">
        {[18, 30, 24, 38, 20, 32, 16].map((height, index) => (
          <span
            key={`${height}-${index}`}
            className="block w-2 rounded-full bg-white/80"
            style={{ height }}
          />
        ))}
      </div>
    </div>
  );
}
