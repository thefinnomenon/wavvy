"use client";

import { useSyncExternalStore } from "react";

import type { useShareableMedia } from "@/hooks/use-shareable-media";
import type { MediaLoadState } from "@/lib/share-media";

type ShareDiagnosticsProps = {
  media: ReturnType<typeof useShareableMedia>;
};

type BrowserDiagnostics = {
  hasShare: boolean;
  hasCanShare: boolean;
  secureContext: boolean;
  topLevel: boolean;
  userAgent: string;
};

export function ShareDiagnostics({ media }: ShareDiagnosticsProps) {
  const browserReady = useBrowserReady();
  const browser = browserReady ? getBrowserDiagnostics() : null;

  return (
    <section className="rounded-[8px] border border-[#e2dbd0] bg-[#fffaf1] p-4">
      <h2 className="text-lg font-black tracking-normal text-[#2f2c28]">
        Technical diagnostics
      </h2>
      <div className="mt-4 grid gap-3 text-sm">
        <DiagnosticRow
          label="navigator.share"
          value={formatBoolean(browser?.hasShare)}
        />
        <DiagnosticRow
          label="navigator.canShare"
          value={formatBoolean(browser?.hasCanShare)}
        />
        <DiagnosticRow
          label="MP3 canShare"
          value={formatCanShare(media.capabilities.audio.canShareResult)}
        />
        <DiagnosticRow
          label="MP4 canShare"
          value={formatCanShare(media.capabilities.video.canShareResult)}
        />
        <DiagnosticRow
          label="Secure context"
          value={formatBoolean(browser?.secureContext)}
        />
        <DiagnosticRow
          label="Top-level page"
          value={formatBoolean(browser?.topLevel)}
        />
        <DiagnosticRow
          label="User agent"
          value={browser?.userAgent ?? "Checking..."}
        />
      </div>

      <div className="mt-5 grid gap-4">
        <MediaDiagnostics title="MP3 file" state={media.audio} />
        <MediaDiagnostics title="MP4 file" state={media.video} />
      </div>

      {media.lastShareStatus ? (
        <p className="mt-4 rounded-[8px] bg-[#e9f8f2] p-3 text-sm font-semibold text-[#0b765e]">
          {media.lastShareStatus}
        </p>
      ) : null}
      {media.lastShareError ? (
        <p className="mt-4 rounded-[8px] bg-[#fff0ee] p-3 text-sm font-semibold text-[#b12d22]">
          {media.lastShareError}
        </p>
      ) : null}
    </section>
  );
}

function getBrowserDiagnostics(): BrowserDiagnostics | null {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return null;
  }

  return {
    hasShare: typeof navigator.share === "function",
    hasCanShare: typeof navigator.canShare === "function",
    secureContext: window.isSecureContext,
    topLevel: window.self === window.top,
    userAgent: navigator.userAgent,
  };
}

function useBrowserReady() {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}

function MediaDiagnostics({
  title,
  state,
}: {
  title: string;
  state: MediaLoadState;
}) {
  return (
    <div className="rounded-[8px] border border-[#e2dbd0] bg-white p-3">
      <h3 className="font-black text-[#2f2c28]">{title}</h3>
      <div className="mt-3 grid gap-2 text-sm">
        <DiagnosticRow label="Status" value={state.status} />
        <DiagnosticRow label="Error" value={state.error ?? "None"} />
        <DiagnosticRow
          label="File MIME type"
          value={state.diagnostics?.declaredMimeType ?? "Not loaded"}
        />
        <DiagnosticRow
          label="Server MIME type"
          value={state.diagnostics?.serverContentType ?? "Not loaded"}
        />
        <DiagnosticRow
          label="File size"
          value={
            state.diagnostics ? `${state.diagnostics.size} bytes` : "Not loaded"
          }
        />
        <DiagnosticRow
          label="Filename"
          value={state.diagnostics?.filename ?? "Not loaded"}
        />
        <DiagnosticRow
          label="Warnings"
          value={state.diagnostics?.warnings.join(" ") || "None"}
        />
      </div>
    </div>
  );
}

function DiagnosticRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 break-words">
      <span className="font-bold text-[#635c54]">{label}</span>
      <span className="text-[#2f2c28]">{value}</span>
    </div>
  );
}

function formatBoolean(value: boolean | undefined) {
  if (typeof value === "undefined") {
    return "Checking...";
  }

  return value ? "Yes" : "No";
}

function formatCanShare(value: boolean | null) {
  if (value === null) {
    return "Not checked";
  }

  return value ? "Yes" : "No";
}
