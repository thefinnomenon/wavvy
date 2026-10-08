"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { track } from "@/lib/analytics/client";

type AudioContextValue = {
  activeId: string | null;
  requestPlay: (id: string, audio: HTMLAudioElement) => Promise<void>;
  pause: (id: string) => void;
  stop: (id: string) => void;
};

const AudioContext = createContext<AudioContextValue | null>(null);

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const requestPlay = useCallback(
    async (id: string, audio: HTMLAudioElement) => {
      if (activeAudioRef.current && activeAudioRef.current !== audio) {
        activeAudioRef.current.pause();
        activeAudioRef.current.currentTime = 0;
      }

      activeAudioRef.current = audio;
      setActiveId(id);
      await audio.play();
      track("audio_play", { wavvId: id.replace(/^detail-/, "") });
    },
    [],
  );

  const pause = useCallback(
    (id: string) => {
      if (activeId === id) {
        activeAudioRef.current?.pause();
        setActiveId(null);
      }
    },
    [activeId],
  );

  const stop = useCallback(
    (id: string) => {
      if (activeId === id) {
        if (activeAudioRef.current) {
          activeAudioRef.current.pause();
          activeAudioRef.current.currentTime = 0;
        }

        setActiveId(null);
      }
    },
    [activeId],
  );

  const value = useMemo(
    () => ({
      activeId,
      requestPlay,
      pause,
      stop,
    }),
    [activeId, pause, requestPlay, stop],
  );

  return (
    <AudioContext.Provider value={value}>{children}</AudioContext.Provider>
  );
}

export function useAudioController() {
  const context = useContext(AudioContext);

  if (!context) {
    throw new Error("useAudioController must be used inside AudioProvider.");
  }

  return context;
}
