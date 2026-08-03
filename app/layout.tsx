import type { Metadata, Viewport } from "next";

import { AudioProvider } from "@/components/audio/audio-provider";
import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

export const metadata: Metadata = {
  title: "Wavvy",
  description: "A small sharing prototype for short reaction audio clips.",
  applicationName: "Wavvy",
  appleWebApp: {
    capable: true,
    title: "Wavvy",
    statusBarStyle: "default",
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0d0d" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body>
        <AudioProvider>{children}</AudioProvider>
        <Toaster />
      </body>
    </html>
  );
}
