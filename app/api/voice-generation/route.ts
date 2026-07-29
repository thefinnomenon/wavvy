import { isVoiceGenerationEnabled, serverEnv } from "@/lib/env/server";
import { generateFishVoiceMessage } from "@/lib/voice/fish";
import { validateVoiceGenerationInput } from "@/lib/voice/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isVoiceGenerationEnabled()) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }

  if (!serverEnv.FISH_API_KEY) {
    return Response.json(
      { error: "Fish Audio is not configured." },
      { status: 503 },
    );
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return Response.json(
      { error: "Invalid form submission." },
      { status: 400 },
    );
  }

  const textValue = formData.get("text");
  const audioValue = formData.get("referenceAudio");
  const consentValue = formData.get("consent");

  if (typeof textValue !== "string" || !(audioValue instanceof File)) {
    return Response.json(
      { error: "Message and reference audio are required." },
      { status: 400 },
    );
  }

  const validationError = validateVoiceGenerationInput({
    text: textValue,
    referenceAudio: audioValue,
    consentConfirmed: consentValue === "confirmed",
  });

  if (validationError) {
    return Response.json({ error: validationError }, { status: 400 });
  }

  try {
    const audio = await generateFishVoiceMessage({
      apiKey: serverEnv.FISH_API_KEY,
      model: serverEnv.FISH_AUDIO_MODEL ?? "s2.1-pro-free",
      referenceAudio: audioValue,
      text: textValue.trim(),
    });

    return new Response(audio, {
      headers: {
        "Cache-Control": "no-store, private",
        "Content-Disposition": 'attachment; filename="wavvy-voice-message.mp3"',
        "Content-Type": "audio/mpeg",
      },
    });
  } catch (error) {
    console.error("[wavvy:fish-audio] generation failed", error);

    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Voice generation failed. Try again.",
      },
      { status: 502 },
    );
  }
}
