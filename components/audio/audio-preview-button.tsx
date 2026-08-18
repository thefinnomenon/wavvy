"use client";

import { Pause, Play } from "lucide-react";
import { useRef, useState } from "react";

import { useAudioController } from "@/components/audio/audio-provider";
import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type AudioPreviewButtonProps = {
  id: string;
  src: string;
  title: string;
  className?: string;
  iconSize?: number;
};

export function AudioPreviewButton({
  id,
  src,
  title,
  className,
  iconSize = 22,
}: AudioPreviewButtonProps) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { activeId, requestPlay, pause, stop } = useAudioController();
  const [error, setError] = useState<string | null>(null);
  const isPlaying = activeId === id;

  async function toggle() {
    setError(null);

    if (!audioRef.current) {
      return;
    }

    if (isPlaying) {
      pause(id);
      return;
    }

    try {
      await requestPlay(id, audioRef.current);
    } catch (playError) {
      setError(
        playError instanceof Error
          ? playError.message
          : t("audio.playbackFailed"),
      );
    }
  }

  return (
    <>
      <Button
        type="button"
        size="icon"
        onClick={toggle}
        aria-label={t(isPlaying ? "audio.pause" : "audio.play", { title })}
        className={cn(
          "h-14 w-14 bg-white text-[#ec4b36] shadow-lg ring-1 ring-black/5 hover:bg-[#fff8f2]",
          className,
        )}
      >
        {isPlaying ? <Pause size={iconSize} /> : <Play size={iconSize} />}
      </Button>
      {error ? (
        <p className="sr-only" role="status">
          {error}
        </p>
      ) : null}
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onEnded={() => stop(id)}
      />
    </>
  );
}
