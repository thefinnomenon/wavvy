import { updateSubmissionMetadata } from "@/app/admin/submissions/actions";
import { AdminShell } from "@/components/admin/admin-shell";
import { prisma } from "@/lib/db/prisma";

export default async function AdminSubmissionsPage() {
  const submissions = prisma
    ? await prisma.submission.findMany({
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          jobs: {
            select: {
              id: true,
              status: true,
            },
          },
        },
      })
    : [];

  return (
    <AdminShell>
      <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
        <h1 className="text-3xl font-black text-[#2f2c28]">Submissions</h1>
        <div className="mt-4 grid gap-3">
          {submissions.length > 0 ? (
            submissions.map((submission) => (
              <article
                key={submission.id}
                className="grid gap-3 rounded-[8px] bg-[#f7f3ec] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-black text-[#2f2c28]">
                    {submission.submittedTitle ?? "Untitled Wavv"}
                  </h2>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-[#635c54]">
                    {submission.status}
                  </span>
                </div>
                <p className="text-sm font-semibold break-all text-[#635c54]">
                  {submission.sourceUrl ??
                    submission.originalObjectKey ??
                    submission.id}
                </p>

                <form action={updateSubmissionMetadata} className="grid gap-3">
                  <input
                    type="hidden"
                    name="submissionId"
                    value={submission.id}
                  />
                  <label className="grid gap-1.5">
                    <span className="text-xs font-black text-[#635c54]">
                      Title
                    </span>
                    <input
                      name="title"
                      defaultValue={submission.submittedTitle ?? ""}
                      className="min-h-10 rounded-[8px] border border-[#e2dbd0] bg-white px-3 py-2 text-sm font-semibold text-[#2f2c28] outline-none focus:border-[#ec4b36] focus:ring-2 focus:ring-[#ec4b36]/20"
                    />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="text-xs font-black text-[#635c54]">
                      Description
                    </span>
                    <textarea
                      name="description"
                      rows={2}
                      defaultValue={submission.submittedDescription ?? ""}
                      className="min-h-20 rounded-[8px] border border-[#e2dbd0] bg-white px-3 py-2 text-sm font-semibold text-[#2f2c28] outline-none focus:border-[#ec4b36] focus:ring-2 focus:ring-[#ec4b36]/20"
                    />
                  </label>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="grid gap-1.5">
                      <span className="text-xs font-black text-[#635c54]">
                        Tags
                      </span>
                      <input
                        name="tags"
                        defaultValue={submission.submittedTags.join(", ")}
                        className="min-h-10 rounded-[8px] border border-[#e2dbd0] bg-white px-3 py-2 text-sm font-semibold text-[#2f2c28] outline-none focus:border-[#ec4b36] focus:ring-2 focus:ring-[#ec4b36]/20"
                      />
                    </label>
                    <label className="grid gap-1.5">
                      <span className="text-xs font-black text-[#635c54]">
                        Language
                      </span>
                      <select
                        name="language"
                        defaultValue={submission.submittedLanguage ?? "und"}
                        className="min-h-10 rounded-[8px] border border-[#e2dbd0] bg-white px-3 py-2 text-sm font-semibold text-[#2f2c28] outline-none focus:border-[#ec4b36] focus:ring-2 focus:ring-[#ec4b36]/20"
                      >
                        <option value="und">Unknown</option>
                        <option value="en">English</option>
                        <option value="pt-BR">Portuguese</option>
                        <option value="es">Spanish</option>
                      </select>
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="min-h-10 cursor-pointer justify-self-start rounded-full bg-white px-3 py-2 text-sm font-black text-[#2f2c28] hover:bg-[#fff8f2]"
                  >
                    Save metadata
                  </button>
                </form>

                <p className="text-xs font-black text-[#635c54]">
                  {submission.jobs.length} processing job
                  {submission.jobs.length === 1 ? "" : "s"}
                </p>
              </article>
            ))
          ) : (
            <p className="text-[#635c54]">No submissions yet.</p>
          )}
        </div>
      </section>
    </AdminShell>
  );
}
