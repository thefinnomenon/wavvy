"use client";

import { Instagram, Share2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/i18n/locale-provider";
import type { useShareableMedia } from "@/hooks/use-shareable-media";
import { isShareDismissalError, type MediaKind } from "@/lib/share-media";
import { cn } from "@/lib/utils";

type ShareButtonsProps = {
  media: ReturnType<typeof useShareableMedia>;
  className?: string;
};

type AudioShareButtonProps = ShareButtonsProps & {
  iconOnly?: boolean;
};

export function AudioShareButton({
  media,
  className,
  iconOnly = false,
}: AudioShareButtonProps) {
  const { t } = useI18n();
  const audio = media.capabilities.audio;

  async function handleShare() {
    if (!audio.enabled) {
      return;
    }

    try {
      await media.share("audio");
    } catch (error) {
      if (!isShareDismissalError(error)) {
        console.error("[wavvy:share]", error);
      }
    }
  }

  return (
    <Button
      type="button"
      size={iconOnly ? "icon" : "default"}
      onClick={() => void handleShare()}
      disabled={!audio.enabled}
      title={audio.enabled ? t("share.audioTitle") : audio.reason}
      aria-label={iconOnly ? t("share.audioLabel") : undefined}
      className={className}
    >
      <Share2 size={18} />
      {iconOnly ? null : t("share.button")}
    </Button>
  );
}

export function ShareButtons({ media, className }: ShareButtonsProps) {
  const { t } = useI18n();
  const audio = media.capabilities.audio;
  const video = media.capabilities.video;

  async function handleShare(kind: MediaKind) {
    const capability = media.capabilities[kind];

    if (!capability.enabled) {
      return;
    }

    try {
      await media.share(kind);
    } catch (error) {
      if (!isShareDismissalError(error)) {
        console.error("[wavvy:share]", error);
      }
    }
  }

  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      <Button
        type="button"
        onClick={() => void handleShare("audio")}
        disabled={!audio.enabled}
        title={audio.enabled ? t("share.audioTitle") : audio.reason}
      >
        <Share2 size={18} />
        {t("share.button")}
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => void handleShare("video")}
        disabled={!video.enabled}
        title={video.enabled ? t("share.videoTitle") : video.reason}
      >
        <Instagram size={18} />
        Instagram
      </Button>
    </div>
  );
}
