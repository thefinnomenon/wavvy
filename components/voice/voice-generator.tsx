"use client";

import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Share2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_VOICE_MESSAGE_CHARACTERS } from "@/lib/voice/validation";

type GeneratedAudio = {
  blob: Blob;
  url: string;
};

async function readGenerationError(response: Response) {
  try {
    const payload = (await response.json()) as { error?: string };
    return payload.error ?? "Voice generation failed.";
  } catch {
    return "Voice generation failed.";
  }
}

export function VoiceGenerator() {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedAudio, setGeneratedAudio] = useState<GeneratedAudio | null>(
    null,
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    return () => {
      if (generatedAudio) {
        URL.revokeObjectURL(generatedAudio.url);
      }
    };
  }, [generatedAudio]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsGenerating(true);

    try {
      const response = await fetch("/api/voice-generation", {
        method: "POST",
        body: new FormData(event.currentTarget),
      });

      if (!response.ok) {
        throw new Error(await readGenerationError(response));
      }

      const blob = await response.blob();
      const nextAudio = {
        blob,
        url: URL.createObjectURL(blob),
      };

      setGeneratedAudio((current) => {
        if (current) {
          URL.revokeObjectURL(current.url);
        }

        return nextAudio;
      });
    } catch (generationError) {
      setError(
        generationError instanceof Error
          ? generationError.message
          : "Voice generation failed.",
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleShare() {
    if (!generatedAudio) {
      return;
    }

    const file = new File([generatedAudio.blob], "wavvy-voice-message.mp3", {
      type: "audio/mpeg",
    });

    if (!navigator.share || !navigator.canShare?.({ files: [file] })) {
      setError("Native file sharing is unavailable. Download the MP3 instead.");
      return;
    }

    try {
      await navigator.share({ files: [file] });
    } catch (shareError) {
      if (
        shareError instanceof DOMException &&
        shareError.name === "AbortError"
      ) {
        return;
      }

      setError("Sharing failed. Download the MP3 instead.");
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="border-border bg-card grid gap-5 rounded-3xl border p-5 shadow-sm sm:p-7"
    >
      <label className="text-card-foreground grid gap-2 text-sm font-bold">
        Reference voice
        <Input
          name="referenceAudio"
          type="file"
          accept="audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm,.m4a"
          required
          className="file:bg-muted file:mr-3 file:rounded-full file:border-0 file:px-3 file:py-2 file:font-bold"
        />
        <span className="text-muted-foreground font-normal">
          Use 20–60 seconds of clean, single-speaker audio. Maximum 8 MB.
        </span>
      </label>

      <label className="text-card-foreground grid gap-2 text-sm font-bold">
        Message
        <textarea
          name="text"
          required
          maxLength={MAX_VOICE_MESSAGE_CHARACTERS}
          rows={4}
          placeholder="You have to study. The exam is tomorrow!"
          className="border-input bg-card text-card-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 w-full resize-none rounded-2xl border px-4 py-3 text-base shadow-sm outline-none focus:ring-2"
        />
        <span className="text-muted-foreground font-normal">
          Up to {MAX_VOICE_MESSAGE_CHARACTERS} characters.
        </span>
      </label>

      <label className="bg-muted text-card-foreground flex items-start gap-3 rounded-2xl p-4 text-sm leading-6">
        <input
          name="consent"
          value="confirmed"
          type="checkbox"
          required
          className="mt-1 h-4 w-4 accent-[#ec4b36]"
        />
        <span>
          I am the speaker in this recording or have documented permission to
          clone and use this voice.
        </span>
      </label>

      <Button type="submit" disabled={isGenerating}>
        {isGenerating ? (
          <LoaderCircle className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {isGenerating ? "Generating…" : "Generate message"}
      </Button>

      {error ? (
        <p role="alert" className="text-sm font-bold text-red-600">
          {error}
        </p>
      ) : null}

      {generatedAudio ? (
        <section className="border-border bg-background grid gap-4 rounded-2xl border p-4">
          <p className="text-card-foreground font-black">
            Your private message
          </p>
          <audio controls src={generatedAudio.url} className="w-full" />
          <div className="grid grid-cols-2 gap-3">
            <Button type="button" onClick={handleShare}>
              <Share2 className="h-4 w-4" />
              Share
            </Button>
            <Button variant="outline" asChild>
              <a href={generatedAudio.url} download="wavvy-voice-message.mp3">
                <Download className="h-4 w-4" />
                Download
              </a>
            </Button>
          </div>
          <p className="text-muted-foreground text-xs leading-5">
            Wavvy does not publish the audio. The temporary Fish voice is
            deleted after generation.
          </p>
        </section>
      ) : null}
    </form>
  );
}
