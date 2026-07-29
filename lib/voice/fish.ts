const FISH_API_BASE_URL = "https://api.fish.audio";

type FishVoiceModel = {
  _id: string;
};

type GenerateFishVoiceMessageInput = {
  apiKey: string;
  model: string;
  referenceAudio: File;
  text: string;
};

async function readFishError(response: Response) {
  const fallback = `Fish Audio request failed with HTTP ${response.status}.`;

  try {
    const payload = (await response.json()) as {
      message?: string;
      detail?: string;
    };

    return payload.message ?? payload.detail ?? fallback;
  } catch {
    return fallback;
  }
}

async function createTemporaryFishVoice(apiKey: string, referenceAudio: File) {
  const body = new FormData();
  body.append("type", "tts");
  body.append("title", `Wavvy temporary voice ${crypto.randomUUID()}`);
  body.append("train_mode", "fast");
  body.append("visibility", "private");
  body.append("description", "Temporary voice for a private Wavvy message");
  body.append("enhance_audio_quality", "true");
  body.append("generate_sample", "false");
  body.append("voices", referenceAudio, referenceAudio.name);

  const response = await fetch(`${FISH_API_BASE_URL}/model`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(await readFishError(response));
  }

  const voice = (await response.json()) as FishVoiceModel;

  if (!voice._id) {
    throw new Error("Fish Audio did not return a voice ID.");
  }

  return voice._id;
}

async function deleteTemporaryFishVoice(apiKey: string, voiceId: string) {
  const response = await fetch(
    `${FISH_API_BASE_URL}/model/${encodeURIComponent(voiceId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `Temporary voice cleanup failed: ${await readFishError(response)}`,
    );
  }
}

export async function generateFishVoiceMessage(
  input: GenerateFishVoiceMessageInput,
) {
  const voiceId = await createTemporaryFishVoice(
    input.apiKey,
    input.referenceAudio,
  );
  let generationError: unknown;

  try {
    const response = await fetch(`${FISH_API_BASE_URL}/v1/tts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
        model: input.model,
      },
      body: JSON.stringify({
        text: input.text,
        reference_id: voiceId,
        format: "mp3",
        mp3_bitrate: 128,
        latency: "balanced",
        normalize: true,
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(await readFishError(response));
    }

    return await response.arrayBuffer();
  } catch (error) {
    generationError = error;
    throw error;
  } finally {
    try {
      await deleteTemporaryFishVoice(input.apiKey, voiceId);
    } catch (cleanupError) {
      console.error("[wavvy:fish-audio] temporary voice cleanup failed", {
        voiceId,
        cleanupError,
      });

      if (!generationError) {
        throw cleanupError;
      }
    }
  }
}
