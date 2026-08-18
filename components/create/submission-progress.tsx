"use client";

import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/i18n/locale-provider";
import type { SubmissionStatusResponse } from "@/lib/submissions/status";

const POLL_INTERVAL_MS = 1_500;

export function SubmissionProgress({
  submissionId,
  onCreateAnother,
}: {
  submissionId: string;
  onCreateAnother: () => void;
}) {
  const { href, locale, t } = useI18n();
  const [status, setStatus] = useState<SubmissionStatusResponse>({
    submissionId,
    title: t("create.progressDefaultTitle"),
    state: "processing",
  });
  const [connectionMessage, setConnectionMessage] = useState("");
  const [fatalMessage, setFatalMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const response = await fetch(
          `/api/submissions/${encodeURIComponent(submissionId)}/status`,
          { cache: "no-store" },
        );
        const result = (await response.json()) as
          SubmissionStatusResponse | { message?: string };

        if (!response.ok || !("state" in result)) {
          const message =
            "message" in result && result.message
              ? locale === "pt-BR"
                ? t("create.statusFailed")
                : result.message
              : t("create.statusFailed");

          if (response.status === 401 || response.status === 404) {
            setFatalMessage(message);
            return;
          }

          throw new Error(message);
        }

        if (cancelled) {
          return;
        }

        setStatus(result);
        setConnectionMessage("");

        if (result.state === "processing") {
          timeout = setTimeout(poll, POLL_INTERVAL_MS);
        }
      } catch {
        if (cancelled) {
          return;
        }

        setConnectionMessage(t("create.reconnecting"));
        timeout = setTimeout(poll, POLL_INTERVAL_MS * 2);
      }
    }

    void poll();

    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [locale, submissionId, t]);

  if (fatalMessage) {
    return (
      <SubmissionResultCard
        icon={<CircleAlert aria-hidden size={30} />}
        eyebrow={t("create.unavailable")}
        title={t("create.couldNotLoad")}
        message={fatalMessage}
        tone="error"
      >
        <Button type="button" variant="outline" onClick={onCreateAnother}>
          {t("create.createAnotherWavv")}
        </Button>
      </SubmissionResultCard>
    );
  }

  if (status.state === "completed" && status.wavv) {
    return (
      <SubmissionResultCard
        icon={<CheckCircle2 aria-hidden size={30} />}
        eyebrow={t("create.published")}
        title={t("create.readyTitle", { title: status.wavv.title })}
        message={t("create.readyMessage")}
        tone="success"
      >
        <Button asChild>
          <Link href={href(status.wavv.url)}>
            {t("create.openWavv")}
            <ArrowRight aria-hidden size={16} />
          </Link>
        </Button>
        <Button type="button" variant="outline" onClick={onCreateAnother}>
          {t("create.createAnother")}
        </Button>
      </SubmissionResultCard>
    );
  }

  if (status.state === "failed") {
    return (
      <SubmissionResultCard
        icon={<CircleAlert aria-hidden size={30} />}
        eyebrow={t("create.processingFailed")}
        title={t("create.couldNotFinish", { title: status.title })}
        message={
          locale === "pt-BR"
            ? t("create.tryAgain")
            : (status.message ?? t("create.tryAgain"))
        }
        tone="error"
      >
        <Button type="button" onClick={onCreateAnother}>
          {t("create.tryAnother")}
        </Button>
      </SubmissionResultCard>
    );
  }

  return (
    <section
      className="border-border bg-card text-card-foreground grid content-start gap-6 rounded-[8px] border p-5 sm:p-7"
      aria-labelledby="submission-progress-title"
      aria-live="polite"
    >
      <div className="flex items-start gap-4">
        <span className="bg-primary/10 text-primary grid h-12 w-12 shrink-0 place-items-center rounded-full">
          <LoaderCircle
            aria-hidden
            size={24}
            className="animate-spin motion-reduce:animate-none"
          />
        </span>
        <div className="min-w-0">
          <p className="text-primary text-sm font-black">
            {t("create.creating")}
          </p>
          <h2
            id="submission-progress-title"
            className="text-card-foreground mt-1 text-2xl font-black tracking-normal"
          >
            {status.title}
          </h2>
          <p className="text-muted-foreground mt-2 text-sm font-semibold">
            {t("create.keepOpen")}
          </p>
        </div>
      </div>

      {connectionMessage ? (
        <p className="text-muted-foreground text-sm font-semibold">
          {connectionMessage}
        </p>
      ) : null}
    </section>
  );
}

function SubmissionResultCard({
  icon,
  eyebrow,
  title,
  message,
  tone,
  children,
}: {
  icon: ReactNode;
  eyebrow: string;
  title: string;
  message: string;
  tone: "success" | "error";
  children: ReactNode;
}) {
  const toneClasses =
    tone === "success"
      ? "bg-[#13ac87]/10 text-[#0b8065]"
      : "bg-destructive/10 text-destructive";

  return (
    <section
      className="border-border bg-card text-card-foreground grid content-start gap-6 rounded-[8px] border p-5 sm:p-7"
      aria-live="polite"
    >
      <div className="flex items-start gap-4">
        <span
          className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${toneClasses}`}
        >
          {icon}
        </span>
        <div>
          <p className="text-sm font-black">{eyebrow}</p>
          <h2 className="text-card-foreground mt-1 text-2xl font-black tracking-normal">
            {title}
          </h2>
          <p className="text-muted-foreground mt-2 text-sm font-semibold">
            {message}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">{children}</div>
    </section>
  );
}
