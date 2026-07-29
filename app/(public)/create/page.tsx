import { notFound } from "next/navigation";

import { SiteHeader } from "@/components/layout/site-header";
import { VoiceGenerator } from "@/components/voice/voice-generator";
import { isVoiceGenerationEnabled } from "@/lib/env/server";

export default function CreateVoiceMessagePage() {
  if (!isVoiceGenerationEnabled()) {
    notFound();
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-screen w-full max-w-2xl gap-6 px-4 pt-6 pb-16 sm:px-6">
        <header>
          <p className="text-sm font-black text-[#13ac87]">
            Private voice message
          </p>
          <h1 className="mt-2 text-4xl font-black tracking-normal text-[#2f2c28] sm:text-5xl">
            Make a voice Wavv.
          </h1>
          <p className="mt-3 text-base leading-7 text-[#635c54]">
            Upload an authorized voice sample, write a short message, then
            preview and share the generated MP3.
          </p>
        </header>

        <VoiceGenerator />
      </main>
    </>
  );
}
