"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { track } from "@/lib/analytics/client";
import type { Locale } from "@/lib/i18n/config";
import { translate, type TranslationKey } from "@/lib/i18n/dictionaries";
import {
  formatShareError,
  getShareCapabilityDecision,
  isShareDismissalError,
  loadShareableMediaFile,
  mediaSpecs,
  shareFile,
  type MediaKind,
  type MediaLoadState,
  type ShareCapabilityDecision,
} from "@/lib/share-media";

const loadingState: MediaLoadState = {
  status: "loading",
  file: null,
  diagnostics: null,
  error: null,
};

const idleState: MediaLoadState = {
  status: "idle",
  file: null,
  diagnostics: null,
  error: null,
};

type ShareableMediaOptions = {
  wavvId?: string;
  audioUrl: string;
  videoUrl?: string;
};

export function useShareableMedia({
  wavvId,
  audioUrl,
  videoUrl,
}: ShareableMediaOptions) {
  const { locale, t } = useI18n();
  const [audio, setAudio] = useState<MediaLoadState>(loadingState);
  const [video, setVideo] = useState<MediaLoadState>(loadingState);
  const [lastShareError, setLastShareError] = useState<string | null>(null);
  const [lastShareStatus, setLastShareStatus] = useState<string | null>(null);
  const browserReady = useBrowserReady();
  const effectiveVideo = videoUrl ? video : idleState;

  useEffect(() => {
    void preload("audio", audioUrl).then(setAudio);
  }, [audioUrl]);

  useEffect(() => {
    if (!videoUrl) {
      return;
    }

    void preload("video", videoUrl).then(setVideo);
  }, [videoUrl]);

  const capabilities = useMemo(() => {
    return {
      audio: getCapability(audio, browserReady, locale),
      video: getCapability(effectiveVideo, browserReady, locale),
    };
  }, [audio, browserReady, effectiveVideo, locale]);

  async function share(kind: MediaKind) {
    setLastShareError(null);
    setLastShareStatus(null);

    const state = kind === "audio" ? audio : effectiveVideo;
    const capability = capabilities[kind];

    if (!state.file || !capability.enabled) {
      const message = capability.reason;
      setLastShareError(message);
      throw new Error(message);
    }

    try {
      if (wavvId) track("share_clicked", { wavvId });
      await shareFile(state.file);
      if (wavvId) track("share_handoff", { wavvId });
      setLastShareStatus(
        t(kind === "audio" ? "share.audioShared" : "share.videoShared"),
      );
    } catch (error) {
      if (isShareDismissalError(error)) {
        if (wavvId) track("share_canceled", { wavvId });
        return;
      }

      const formatted = formatShareError(error);
      if (wavvId) track("share_failed", { wavvId });
      setLastShareError(formatted);
      throw error;
    }
  }

  return {
    audio,
    video: effectiveVideo,
    capabilities,
    lastShareError,
    lastShareStatus,
    share,
  };
}

async function preload(kind: MediaKind, url: string): Promise<MediaLoadState> {
  const spec = {
    ...mediaSpecs[kind],
    url,
  };

  return loadShareableMediaFile(spec)
    .then((loaded) => ({
      status: "ready" as const,
      file: loaded.file,
      diagnostics: loaded.diagnostics,
      error: null,
    }))
    .catch((error: unknown) => ({
      status: "error" as const,
      file: null,
      diagnostics: null,
      error: formatShareError(error),
    }));
}

function getCapability(
  state: MediaLoadState,
  browserReady: boolean,
  locale: Locale,
): ShareCapabilityDecision & {
  canShareResult: boolean | null;
  hasShare: boolean;
  hasCanShare: boolean;
} {
  if (!browserReady || typeof navigator === "undefined") {
    const decision = getShareCapabilityDecision({
      hasShare: false,
      hasCanShare: false,
      canShareResult: null,
      hasFile: Boolean(state.file),
      status: state.status,
    });
    return {
      ...decision,
      reason: localizeCapabilityReason(decision.reason, locale),
      canShareResult: null,
      hasShare: false,
      hasCanShare: false,
    };
  }

  const hasShare = typeof navigator.share === "function";
  const hasCanShare = typeof navigator.canShare === "function";
  const canShareResult =
    hasCanShare && state.file
      ? navigator.canShare({
          files: [state.file],
        })
      : null;

  const decision = getShareCapabilityDecision({
    hasShare,
    hasCanShare,
    canShareResult,
    hasFile: Boolean(state.file),
    status: state.status,
  });

  return {
    ...decision,
    reason: localizeCapabilityReason(decision.reason, locale),
    canShareResult,
    hasShare,
    hasCanShare,
  };
}

const capabilityReasonKeys: Partial<Record<string, TranslationKey>> = {
  "Media file is unavailable.": "share.unavailable",
  "Media file is still preloading.": "share.loading",
  "Media file is not ready.": "share.notReady",
  "The browser rejected this file type for native sharing.":
    "share.unsupported",
};

function localizeCapabilityReason(reason: string, locale: Locale) {
  const key = capabilityReasonKeys[reason];
  return key ? translate(locale, key) : reason;
}

function useBrowserReady() {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}
