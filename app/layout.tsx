import type { Metadata, Viewport } from "next";

import { AudioProvider } from "@/components/audio/audio-provider";
import { PageTracker } from "@/components/analytics/page-tracker";
import { LocaleProvider } from "@/components/i18n/locale-provider";
import { Toaster } from "@/components/ui/sonner";
import { getAppUrl } from "@/lib/env/server";
import { getServerTranslator } from "@/lib/i18n/server";

import "./globals.css";

export const appIcons: Metadata["icons"] = {
  icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
  apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
};

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerTranslator();
  return {
    metadataBase: new URL(getAppUrl()),
    title: "Wavvy",
    description: t("meta.description"),
    applicationName: "Wavvy",
    appleWebApp: {
      capable: true,
      title: "Wavvy",
      statusBarStyle: "default",
    },
    icons: appIcons,
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0d0d" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { locale } = await getServerTranslator();

  return (
    <html lang={locale}>
      <body>
        <LocaleProvider locale={locale}>
          <PageTracker />
          <AudioProvider>{children}</AudioProvider>
          <Toaster />
        </LocaleProvider>
      </body>
    </html>
  );
}
