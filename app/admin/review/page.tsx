import Link from "next/link";

import { publishWavv } from "@/app/admin/review/actions";
import { AdminShell } from "@/components/admin/admin-shell";
import { AudioPreviewButton } from "@/components/audio/audio-preview-button";
import { DeleteReviewWavvForm } from "@/components/admin/delete-review-wavv-form";
import { WavvArt } from "@/components/waves/wave-art";
import { prisma } from "@/lib/db/prisma";

export default async function AdminReviewPage() {
  const waves = prisma
    ? await prisma.wavv.findMany({
        where: { status: "READY_FOR_REVIEW" },
        orderBy: { createdAt: "desc" },
        include: {
          category: true,
          originalSubmission: {
            select: {
              id: true,
              sourceUrl: true,
              originalObjectKey: true,
              status: true,
            },
          },
        },
      })
    : [];

  return (
    <AdminShell>
      <section className="rounded-[8px] border border-border bg-card p-5 text-card-foreground">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-black text-card-foreground">
              Review queue
            </h1>
            <p className="mt-2 text-muted-foreground">
              Processed Wavvs waiting for publish approval.
            </p>
          </div>
          <Link
            href="/admin/jobs"
            className="rounded-full border border-border px-4 py-2 text-sm font-black text-card-foreground hover:bg-muted"
          >
            Jobs
          </Link>
        </div>

        <div className="mt-5 grid gap-4">
          {waves.length > 0 ? (
            waves.map((wave) => (
              <article
                key={wave.id}
                className="grid gap-4 rounded-[8px] bg-muted p-4 md:grid-cols-[160px_minmax(0,1fr)]"
              >
                <div className="relative aspect-square overflow-hidden rounded-[8px] bg-card">
                  <WavvArt
                    title={wave.title}
                    imageUrl={
                      wave.imageKey ? `/media/${wave.imageKey}` : undefined
                    }
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/5">
                    <AudioPreviewButton
                      id={`review-${wave.id}`}
                      src={`/media/${wave.audioKey}`}
                      title={wave.title}
                    />
                  </div>
                </div>

                <div className="grid gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-xl font-black text-card-foreground">
                        {wave.title}
                      </h2>
                      <p className="mt-1 text-sm font-semibold text-muted-foreground">
                        {wave.category.name} · {wave.durationSeconds.toFixed(1)}
                        s
                      </p>
                    </div>
                    <span className="rounded-full bg-card px-3 py-1 text-xs font-black text-muted-foreground">
                      {wave.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 text-sm font-bold">
                    <a
                      href={`/media/${wave.audioKey}`}
                      className="rounded-full bg-card px-3 py-1 text-card-foreground hover:text-[#ec4b36]"
                    >
                      Audio
                    </a>
                    {wave.videoKey ? (
                      <a
                        href={`/media/${wave.videoKey}`}
                        className="rounded-full bg-card px-3 py-1 text-card-foreground hover:text-[#ec4b36]"
                      >
                        Video
                      </a>
                    ) : null}
                    <Link
                      href={`/admin/submissions`}
                      className="rounded-full bg-card px-3 py-1 text-card-foreground hover:text-[#ec4b36]"
                    >
                      Submission
                    </Link>
                  </div>

                  <p className="text-xs font-semibold break-all text-muted-foreground">
                    {wave.originalSubmission?.sourceUrl ??
                      wave.originalSubmission?.originalObjectKey ??
                      wave.originalSubmission?.id}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <form action={publishWavv}>
                      <input type="hidden" name="wavvId" value={wave.id} />
                      <button
                        type="submit"
                        className="min-h-11 cursor-pointer rounded-full bg-[#ec4b36] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#d83f2f]"
                      >
                        Publish
                      </button>
                    </form>
                    <DeleteReviewWavvForm wavvId={wave.id} />
                  </div>
                </div>
              </article>
            ))
          ) : (
            <p className="rounded-[8px] bg-muted p-4 text-muted-foreground">
              No Wavvs are ready for review yet.
            </p>
          )}
        </div>
      </section>
    </AdminShell>
  );
}
