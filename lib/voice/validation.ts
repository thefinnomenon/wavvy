export const MAX_VOICE_MESSAGE_CHARACTERS = 240;
export const MAX_REFERENCE_AUDIO_BYTES = 8 * 1024 * 1024;

const acceptedAudioTypes = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/x-m4a",
  "audio/x-wav",
]);

export type VoiceGenerationInput = {
  text: string;
  referenceAudio: File;
  consentConfirmed: boolean;
};

export function validateVoiceGenerationInput(
  input: VoiceGenerationInput,
): string | null {
  const text = input.text.trim();

  if (!text) {
    return "Enter a message to generate.";
  }

  if (text.length > MAX_VOICE_MESSAGE_CHARACTERS) {
    return `Keep the message under ${MAX_VOICE_MESSAGE_CHARACTERS} characters.`;
  }

  if (!input.consentConfirmed) {
    return "Confirm that you own the voice or have permission to clone it.";
  }

  if (!acceptedAudioTypes.has(input.referenceAudio.type)) {
    return "Upload an MP3, WAV, M4A, OGG, or WebM audio file.";
  }

  if (input.referenceAudio.size <= 0) {
    return "The reference audio file is empty.";
  }

  if (input.referenceAudio.size > MAX_REFERENCE_AUDIO_BYTES) {
    return "Keep the reference audio under 8 MB.";
  }

  return null;
}
