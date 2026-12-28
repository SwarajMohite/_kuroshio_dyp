import type { Metadata } from "next";
import Script from "next/script";
import { Suspense } from "react";
import { AuthProvider } from "../lib/auth-context";
import { AuthModal } from "../components/auth-modal";
import { GoogleTranslateWidget } from "../components/google-translate";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { SahayakLauncher } from "../components/sahayak-launcher";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sevarth — Discover Government Schemes",
  description:
    "Search, filter, and check your eligibility for Central and State welfare schemes with Sahayak RAG AI guidance.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
      </head>
      <body className="bg-light-background text-gov-text font-body antialiased min-h-screen flex flex-col">
        <AuthProvider>
          <Suspense fallback={<div className="h-28 bg-navy" />}>
            <SiteHeader />
          </Suspense>
          <div className="flex-1 flex flex-col">{children}</div>
          <Suspense fallback={null}>
            <SahayakLauncher />
          </Suspense>
          <SiteFooter />
          <AuthModal />
          <Suspense fallback={null}>
            <GoogleTranslateWidget />
          </Suspense>
        </AuthProvider>
        <Script
          src="https://cloud.livekit.io/embed-popup.js"
          data-lk-agent="CA_ssXzKaGUsWmM"
          data-lk-color="#002CF2"
        />
      </body>
    </html>
  );
}
