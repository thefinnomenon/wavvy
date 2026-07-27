import { SiteHeader } from "@/components/layout/site-header";

export default function AccountPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid min-h-screen w-full max-w-4xl gap-6 px-4 pb-12 sm:px-6">
        <h1 className="text-4xl font-black tracking-normal text-[#2f2c28]">
          Account
        </h1>
        <section className="rounded-[8px] border border-[#e2dbd0] bg-white p-5">
          <h2 className="text-xl font-black text-[#2f2c28]">
            Account sign-in is paused
          </h2>
          <p className="mt-2 text-sm text-[#635c54]">
            Use the temporary admin password page for internal uploads and
            review while Wavvy is still pre-launch.
          </p>
        </section>
      </main>
    </>
  );
}
