import { normalizeTranscript } from "@/lib/ai/audio-backfill";

export const maxTranscriptionBytes = 25 * 1024 * 1024;
export const defaultTranscriptionModel = "gpt-4o-mini-transcribe";

export function transcriptionPrompt(title?: string) {
  const titleHint = title?.trim()
    ? ` The existing source title is "${title.trim()}"; use it only as a vocabulary and spelling hint because it may be inaccurate.`
    : "";

  return `Transcribe the speech exactly in its original language.${titleHint} Include clearly audible non-speech events as concise square-bracket labels, for example [laughter], [applause], [cheering], [scream], [crying], [music], [sound effect], or [animal sound]. Never infer speech or an event that is not audible.`;
}

export async function transcribeAudio(input: {
  apiKey: string;
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
  title?: string;
  model?: string;
}) {
  if (input.bytes.byteLength > maxTranscriptionBytes) {
    throw new Error(
      `Audio is ${input.bytes.byteLength} bytes; the transcription limit is ${maxTranscriptionBytes} bytes.`,
    );
  }

  const fileBuffer = new ArrayBuffer(input.bytes.byteLength);
  new Uint8Array(fileBuffer).set(input.bytes);
  const form = new FormData();
  form.set(
    "file",
    new File([fileBuffer], input.fileName, { type: input.contentType }),
  );
  form.set("model", input.model?.trim() || defaultTranscriptionModel);
  form.set("response_format", "json");
  form.set("prompt", transcriptionPrompt(input.title));

  const response = await fetch(
    "https://api.openai.com/v1/audio/transcriptions",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.apiKey}`,
      },
      body: form,
      signal: AbortSignal.timeout(120_000),
    },
  );
  const body = (await response.json()) as {
    text?: unknown;
    error?: { message?: unknown };
  };

  if (!response.ok) {
    throw new Error(
      typeof body.error?.message === "string"
        ? body.error.message
        : `OpenAI transcription failed with HTTP ${response.status}.`,
    );
  }

  const transcript =
    typeof body.text === "string" ? normalizeTranscript(body.text) : "";

  return transcript || "[No speech detected]";
}
