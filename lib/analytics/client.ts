"use client";
import {
  analyticsPath,
  type AnalyticsEventName,
} from "@/lib/analytics/analytics";
type EventOptions = {
  wavvId?: string;
  flowId?: string;
  metadata?: { source?: "file" | "link"; resultCount?: number };
};
type Context = { visitorId: string; sessionId: string; flowId?: string };
type Event = { id: string; name: AnalyticsEventName; path: string } & Omit<
  EventOptions,
  "flowId"
>;
let fallbackVisitor: string | undefined;
let fallbackSession: string | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;
const pending = new Map<string, { context: Context; events: Event[] }>();
export function analyticsContext(flowId?: string) {
  const now = Date.now();
  let visitorId = (fallbackVisitor ??= crypto.randomUUID());
  let sessionId = (fallbackSession ??= crypto.randomUUID());
  try {
    visitorId = localStorage.getItem("wavvy-visitor") ?? visitorId;
    if (!/^[0-9a-f-]{36}$/i.test(visitorId)) visitorId = crypto.randomUUID();
    localStorage.setItem("wavvy-visitor", visitorId);
    const storedSession = sessionStorage.getItem("wavvy-session");
    const lastActive = Number(sessionStorage.getItem("wavvy-session-active"));
    sessionId =
      storedSession && now - lastActive < 30 * 60_000
        ? storedSession
        : crypto.randomUUID();
    sessionStorage.setItem("wavvy-session", sessionId);
    sessionStorage.setItem("wavvy-session-active", String(now));
  } catch {
    /* Tracking still works for this page when browser storage is blocked. */
  }
  return { visitorId, sessionId, ...(flowId ? { flowId } : {}) };
}
export function analyticsHeaders(flowId?: string) {
  flush();
  const context = analyticsContext(flowId);
  return {
    "x-wavvy-visitor-id": context.visitorId,
    "x-wavvy-session-id": context.sessionId,
    ...(flowId ? { "x-wavvy-flow-id": flowId } : {}),
  };
}
export function track(name: AnalyticsEventName, options: EventOptions = {}) {
  if (typeof window === "undefined") return;
  const path = analyticsPath(window.location.pathname);
  if (!path) return;
  if (!listening) {
    window.addEventListener("pagehide", () => flush());
    listening = true;
  }
  const { flowId, ...eventOptions } = options;
  const context = analyticsContext(flowId);
  const key = `${context.sessionId}:${flowId ?? ""}`;
  const batch = pending.get(key) ?? { context, events: [] };
  batch.events.push({ id: crypto.randomUUID(), name, path, ...eventOptions });
  pending.set(key, batch);
  if (batch.events.length >= 20) flush();
  else if (!timer) timer = setTimeout(flush, 150);
}
function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  for (const batch of pending.values()) {
    void fetch("/api/analytics", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...batch.context, events: batch.events }),
    })
      .then((response) => {
        if (!response.ok)
          console.warn("Analytics events were not recorded", {
            status: response.status,
          });
      })
      .catch(() => {
        console.warn("Analytics request failed");
      });
  }
  pending.clear();
}
