import { AudioLines } from "lucide-react";

import { cn } from "@/lib/utils";

type WavvArtProps = {
  title: string;
  imageUrl?: string;
  className?: string;
};

export function WavvArt({ title, imageUrl, className }: WavvArtProps) {
  if (imageUrl) {
    return (
      <div
        aria-label={`Artwork for ${title}`}
        role="img"
        className={cn("h-full w-full object-cover", className)}
        style={{
          backgroundImage: `url(${imageUrl})`,
          backgroundPosition: "center",
          backgroundSize: "cover",
        }}
      />
    );
  }

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-3 bg-[#ec4b36] text-white",
        className,
      )}
      aria-label={`Placeholder artwork for ${title}`}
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
