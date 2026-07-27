"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { detectMediaProvider } from "@/lib/media/source-adapters";

export function UploadWavvForm() {
  const [url, setUrl] = useState("");
  const provider = url ? safeProvider(url) : null;

  return (
    <div className="grid gap-4 rounded-[8px] border border-[#e2dbd0] bg-white p-5">
      <section className="grid gap-2">
        <h2 className="text-xl font-black text-[#2f2c28]">
          Direct file upload
        </h2>
        <Input type="file" accept="audio/*,video/*" />
        <p className="text-sm text-[#635c54]">
          Public uploads are disabled while internal ingestion is being tested.
        </p>
      </section>
      <section className="grid gap-2">
        <h2 className="text-xl font-black text-[#2f2c28]">
          Media URL submission
        </h2>
        <Input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://example.com/reaction.mp3"
        />
        {provider ? (
          <p className="text-sm font-semibold text-[#635c54]">
            Detected provider: {provider}
          </p>
        ) : null}
      </section>
      <Button type="button" disabled>
        Submit for review
      </Button>
    </div>
  );
}

function safeProvider(url: string) {
  try {
    return detectMediaProvider(url);
  } catch {
    return "invalid-url";
  }
}
