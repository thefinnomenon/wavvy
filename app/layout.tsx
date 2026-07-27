import type { Metadata, Viewport } from "next";

import { AudioProvider } from "@/components/audio/audio-provider";
import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

export const metadata: Metadata = {
  title: "Wavvy",
  description: "A small sharing prototype for short reaction audio clips.",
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
