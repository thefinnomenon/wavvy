import { redirect } from "next/navigation";

import { AccountWavvs } from "@/components/account/account-wavvs";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { SiteHeader } from "@/components/layout/site-header";
import { signInHref } from "@/lib/auth/redirect";
import { localePath } from "@/lib/i18n/config";
import { getServerTranslator } from "@/lib/i18n/server";
import { getAccountWavvs } from "@/server/services/account-wavvs";
import { getCurrentUser } from "@/server/services/auth-session";

export const dynamic = "force-dynamic";

type AccountPageProps = {
  searchParams: Promise<{ cursor?: string }>;
};

export default async function AccountPage({ searchParams }: AccountPageProps) {
  const { locale, t } = await getServerTranslator();
  const user = await getCurrentUser();

  if (!user) {
    const accountPath = localePath("/account", locale);
    redirect(localePath(signInHref(accountPath), locale));
  }

  const { cursor } = await searchParams;
  const wavvPage = await getAccountWavvs(user.id, locale, cursor);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid w-full max-w-4xl gap-8 px-4 pb-12 sm:px-6">
        <h1 className="text-4xl font-black tracking-normal text-[#2f2c28]">
          {t("account.title")}
        </h1>
        <section className="grid gap-5 rounded-[8px] border border-[#e2dbd0] bg-white p-5">
          <div className="flex items-center gap-3">
            <div className="bg-primary text-primary-foreground flex h-12 w-12 items-center justify-center rounded-full text-lg font-black">
              {(user.name || user.email || "W").charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-black text-[#2f2c28]">
                {user.name || t("account.defaultName")}
              </h2>
              <p className="truncate text-sm text-[#635c54]">{user.email}</p>
            </div>
          </div>
          <div>
            <SignOutButton />
          </div>
        </section>
        <AccountWavvs
          wavvs={wavvPage.wavvs}
          nextCursor={wavvPage.nextCursor}
          isLaterPage={wavvPage.hasPreviousPage}
        />
      </main>
    </>
  );
}
