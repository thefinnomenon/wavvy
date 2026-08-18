import { redirect } from "next/navigation";

import { InternalUploadForm } from "@/components/admin/internal-upload-form";
import { SiteHeader } from "@/components/layout/site-header";
import { signInHref } from "@/lib/auth/redirect";
import { localePath } from "@/lib/i18n/config";
import { getServerTranslator } from "@/lib/i18n/server";
import { getCurrentUser } from "@/server/services/auth-session";

export const dynamic = "force-dynamic";

type CreatePageProps = {
  searchParams: Promise<{
    submission?: string | string[];
    url?: string | string[];
  }>;
};

export default async function CreateWavvPage({
  searchParams,
}: CreatePageProps) {
  const { locale, t } = await getServerTranslator();
  const params = await searchParams;
  const rawImportURL = Array.isArray(params.url) ? params.url[0] : params.url;
  const rawSubmissionId = Array.isArray(params.submission)
    ? params.submission[0]
    : params.submission;
  const importURL = rawImportURL?.trim().slice(0, 4096) ?? "";
  const submissionId = normalizeSubmissionId(rawSubmissionId);
  const importError =
    importURL && !isHttpURL(importURL) ? t("create.invalidUrl") : null;
  const returnToPath = submissionId
    ? `/create?${new URLSearchParams({ submission: submissionId }).toString()}`
    : importURL
      ? `/create?${new URLSearchParams({ url: importURL }).toString()}`
      : "/create";
  const returnTo = localePath(returnToPath, locale);
  const user = await getCurrentUser();

  if (!user) {
    redirect(localePath(signInHref(returnTo), locale));
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-screen w-full max-w-3xl content-start gap-6 px-4 pt-6 pb-16 sm:px-6">
        <header>
          <p className="text-sm font-black text-[#13ac87]">
            {t("create.eyebrow")}
          </p>
          <h1 className="mt-2 text-4xl font-black tracking-normal text-[#2f2c28] sm:text-5xl">
            {t("create.title")}
          </h1>
          <p className="mt-3 text-base leading-7 text-[#635c54]">
            {t("create.description")}
          </p>
        </header>

        {importError ? (
          <p
            className="rounded-[8px] border border-[#e2dbd0] bg-white p-3 text-sm font-semibold text-[#9f2f24]"
            role="alert"
          >
            {importError}
          </p>
        ) : null}
        <InternalUploadForm
          initialSourceUrl={importURL}
          initialSubmissionId={submissionId}
        />
      </main>
    </>
  );
}

function normalizeSubmissionId(value?: string) {
  const submissionId = value?.trim() ?? "";
  return /^[a-zA-Z0-9_-]{1,64}$/.test(submissionId) ? submissionId : "";
}

function isHttpURL(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
