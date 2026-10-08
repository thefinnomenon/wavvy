"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { WavvGrid } from "@/components/waves/wave-grid";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/i18n/locale-provider";
import { track } from "@/lib/analytics/client";
import {
  appendSearchPage,
  searchResultSchema,
} from "@/lib/search/result-schema";
import type { WavvSearchResult } from "@/lib/waves/types";
export function SearchResults({
  initial,
  query,
  category,
}: {
  initial: WavvSearchResult;
  query: string;
  category?: string;
}) {
  const { t } = useI18n();
  const [waves, setWaves] = useState(initial.waves);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const tracked = useRef(false);
  useEffect(() => {
    if (!tracked.current) {
      tracked.current = true;
      track("search_results", { metadata: { resultCount: initial.total } });
    }
    return () => requestRef.current?.abort();
  }, [initial.total]);
  const loadMore = useCallback(async () => {
    if (!cursor || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError(false);
    try {
      const params = new URLSearchParams({
        q: query,
        cursor,
        ...(category ? { category } : {}),
      });
      const response = await fetch(`/api/search?${params}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Search failed");
      const result = searchResultSchema.parse(await response.json());
      if (controller.signal.aborted) return;
      setWaves((current) => appendSearchPage(current, result.waves));
      setCursor(result.nextCursor === cursor ? null : result.nextCursor);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }, [category, cursor, query]);
  useEffect(() => {
    if (
      !cursor ||
      loading ||
      error ||
      !sentinel.current ||
      !window.IntersectionObserver
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "400px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [cursor, error, loadMore, loading]);
  return (
    <section
      className="grid gap-4"
      aria-label={t("search.title")}
      aria-busy={loading}
    >
      <WavvGrid waves={waves} />
      <div ref={sentinel} className="flex min-h-12 flex-col items-center gap-3">
        <p
          role={error ? "alert" : "status"}
          className="text-muted-foreground text-sm"
        >
          {error
            ? t("search.loadError")
            : loading
              ? t("search.loadingMore")
              : !cursor && waves.length
                ? t("search.end")
                : ""}
        </p>
        {cursor ? (
          <Button
            variant="outline"
            disabled={loading}
            onClick={() => void loadMore()}
          >
            {error ? t("search.retry") : t("search.loadMore")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
