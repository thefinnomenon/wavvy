import Link from "next/link";

import { publishWavv } from "@/app/admin/review/actions";
import { AdminShell } from "@/components/admin/admin-shell";
import { AudioPreviewButton } from "@/components/audio/audio-preview-button";
import { DeleteReviewWavvForm } from "@/components/admin/delete-review-wavv-form";
import { WavvArt } from "@/components/waves/wave-art";
import { prisma } from "@/lib/db/prisma";
import {
  aiTagNames,
  publicTagNames,
  type TagAssociation,
} from "@/lib/tag-provenance";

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
          tags: {
            select: {
              source: true,
              tag: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      })
    : [];

  return (
    <AdminShell>
      <section className="border-border bg-card text-card-foreground rounded-[8px] border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-card-foreground text-3xl font-black">
              Review queue
            </h1>
            <p className="text-muted-foreground mt-2">
              Processed Wavvs waiting for publish approval.
            </p>
          </div>
          <Link
            href="/admin/jobs"
            className="border-border text-card-foreground hover:bg-muted rounded-full border px-4 py-2 text-sm font-black"
          >
            Jobs
          </Link>
        </div>

        <div className="mt-5 grid gap-4">
          {waves.length > 0 ? (
            waves.map((wave) => (
              <article
                key={wave.id}
                className="bg-muted grid gap-4 rounded-[8px] p-4 md:grid-cols-[160px_minmax(0,1fr)]"
              >
                <div className="bg-card relative aspect-square overflow-hidden rounded-[8px]">
                  <WavvArt
                    title={wave.title}
                    imageUrl={
                      wave.imageKey ? `/media/${wave.imageKey}` : undefined
                    }
                    sizes="160px"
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
                      <h2 className="text-card-foreground text-xl font-black">
                        {wave.title}
                      </h2>
                      <p className="text-muted-foreground mt-1 text-sm font-semibold">
                        {wave.category.name} · {wave.durationSeconds.toFixed(1)}
                        s
                      </p>
                    </div>
                    <span className="bg-card text-muted-foreground rounded-full px-3 py-1 text-xs font-black">
                      {wave.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 text-sm font-bold">
                    <a
                      href={`/media/${wave.audioKey}`}
                      className="bg-card text-card-foreground rounded-full px-3 py-1 hover:text-[#ec4b36]"
                    >
                      Audio
                    </a>
                    {wave.videoKey ? (
                      <a
                        href={`/media/${wave.videoKey}`}
                        className="bg-card text-card-foreground rounded-full px-3 py-1 hover:text-[#ec4b36]"
                      >
                        Video
                      </a>
                    ) : null}
                    <Link
                      href={`/admin/submissions`}
                      className="bg-card text-card-foreground rounded-full px-3 py-1 hover:text-[#ec4b36]"
                    >
                      Submission
                    </Link>
                  </div>

                  <p className="text-muted-foreground text-xs font-semibold break-all">
                    {wave.originalSubmission?.sourceUrl ??
                      wave.originalSubmission?.originalObjectKey ??
                      wave.originalSubmission?.id}
                  </p>

                  <ReviewTags tags={wave.tags} />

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
            <p className="bg-muted text-muted-foreground rounded-[8px] p-4">
              No Wavvs are ready for review yet.
            </p>
          )}
        </div>
      </section>
    </AdminShell>
  );
}

function ReviewTags({ tags }: { tags: TagAssociation[] }) {
  const visibleTags = publicTagNames(tags);
  const aiTags = aiTagNames(tags);

  if (!visibleTags.length && !aiTags.length) {
    return null;
  }

  return (
    <div className="grid gap-2 text-xs font-semibold">
      {visibleTags.length ? (
        <TagGroup label="Visible tags" tags={visibleTags} />
      ) : null}
      {aiTags.length ? (
        <TagGroup label="AI search tags · hidden publicly" tags={aiTags} />
      ) : null}
    </div>
  );
}

function TagGroup({ label, tags }: { label: string; tags: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">{label}</span>
      {tags.map((tag) => (
        <span
          key={tag}
          className="border-border bg-card text-card-foreground rounded-full border px-2 py-1"
        >
          {tag}
        </span>
      ))}
    </div>
  );
}
