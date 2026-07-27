import { processingPipelineSteps } from "@/server/jobs/pipeline";
import { AdminShell } from "@/components/admin/admin-shell";
import { prisma } from "@/lib/db/prisma";

export default async function AdminJobsPage() {
  const jobs = prisma
    ? await prisma.processingJob.findMany({
        where: {
          type: "PROCESS_SUBMISSION",
        },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          submission: {
            select: {
              submittedTitle: true,
              sourceUrl: true,
            },
          },
        },
      })
    : [];

  return (
    <AdminShell>
      <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
        <h1 className="text-3xl font-black text-[#2f2c28]">Processing jobs</h1>
        <p className="mt-2 text-[#635c54]">
          One processing job is created per submission. These are the steps that
          run inside that job.
        </p>
        <div className="mt-4 grid gap-2">
          {processingPipelineSteps.map((stage) => (
            <div
              key={stage.type}
              className="flex items-center justify-between gap-4 rounded-[8px] bg-[#f7f3ec] p-3"
            >
              <span className="font-bold text-[#2f2c28]">{stage.label}</span>
              <span className="text-xs font-black text-[#635c54]">
                {stage.type}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
        <h2 className="text-2xl font-black text-[#2f2c28]">Recent queue</h2>
        <div className="mt-4 grid gap-2">
          {jobs.length > 0 ? (
            jobs.map((job) => (
              <div
                key={job.id}
                className="grid gap-1 rounded-[8px] bg-[#f7f3ec] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-black text-[#2f2c28]">{job.type}</p>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-[#635c54]">
                    {job.status}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#635c54]">
                  {job.submission?.submittedTitle ??
                    job.submission?.sourceUrl ??
                    job.submissionId ??
                    "No submission"}
                </p>
              </div>
            ))
          ) : (
            <p className="text-[#635c54]">No jobs queued yet.</p>
          )}
        </div>
      </section>
    </AdminShell>
  );
}
