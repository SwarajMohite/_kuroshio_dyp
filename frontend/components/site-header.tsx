"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { SUPPORTED_LANGUAGES, useAuth, type Language } from "../lib/auth-context";
import { useVoice } from "../lib/use-voice";

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isGuest, openAuthModal, signOut, language, setLanguage } =
    useAuth();
  const { listening, startListening, stopListening } = useVoice();
  const [searchQuery, setSearchQuery] = useState("");

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/?q=${encodeURIComponent(q)}#scheme-explorer` : "/#scheme-explorer");
  }

  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    "Citizen";

  const isBrowse = pathname === "/";
  const isCheck = pathname.startsWith("/check");
  const isEval = pathname.startsWith("/evaluation");
  const isSahayak = pathname.startsWith("/sahayak") || pathname.startsWith("/schemes");
  const isProfile = pathname.startsWith("/profile");

  return (
    <>
      {/* Top Utility Bar (#0B2E42) */}
      <div className="bg-navy text-on-navy">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>Government Welfare Access Portal • GIGW 3.0 &amp; WCAG 2.1 AA</span>
          <div className="flex items-center gap-4">
            <span className="hidden sm:inline">
              USSD: *99*738# • Helpline: 1800-11-7382
            </span>
            <label htmlFor="lang-select" className="sr-only">
              Select language
            </label>
            <select
              id="lang-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="notranslate px-2 py-1 rounded border border-gov-sky bg-navy text-on-navy text-xs font-medium cursor-pointer focus:outline-none focus:border-gov-teal"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Header (White, Logo & Title #0B2E42) */}
      <header className="bg-light-surface border-b border-gov-grey sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 sm:gap-6">
            <Link
              href="/"
              className="flex items-center gap-3 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gov-primary rounded"
            >
              <span className="w-10 h-10 rounded bg-gov-primary text-on-gov-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                  account_balance
                </span>
              </span>
              <span className="flex flex-col">
                <span className="font-headline text-xl font-semibold text-navy leading-none">
                  Sevarth
                </span>
                <span className="hidden sm:block text-xs text-gov-text mt-0.5">
                  Citizen Welfare Platform
                </span>
              </span>
            </Link>

            {/* Header Search (Desktop) */}
            <form
              onSubmit={handleSearch}
              role="search"
              className="hidden lg:flex items-center relative w-72 xl:w-80"
            >
              <label htmlFor="header-search" className="sr-only">
                Enter scheme name to search
              </label>
              <input
                id="header-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search schemes or speak..."
                className="w-full h-10 pl-3 pr-16 rounded bg-light-surface border border-input-border text-gov-text placeholder:text-input-border text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
              />
              <button
                type="button"
                onClick={() =>
                  listening
                    ? stopListening()
                    : startListening((text) => {
                        setSearchQuery(text);
                        router.push(`/?q=${encodeURIComponent(text)}#scheme-explorer`);
                      })
                }
                aria-label={listening ? "Stop voice search" : "Voice search"}
                title={listening ? "Listening..." : "Search by voice"}
                className={`absolute right-9 flex items-center justify-center cursor-pointer ${
                  listening ? "text-light-error animate-pulse" : "text-gov-blue hover:text-navy"
                }`}
              >
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  {listening ? "mic_off" : "mic"}
                </span>
              </button>
              <button
                type="submit"
                aria-label="Search schemes"
                className="absolute right-2.5 text-gov-blue hover:text-navy flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  search
                </span>
              </button>
            </form>
          </div>

          <div className="flex items-center gap-2">
            {isGuest ? (
              <>
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-gov-light border border-gov-grey text-xs font-medium text-navy">
                  <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
                  Guest Mode
                </span>
                <button
                  type="button"
                  onClick={() => openAuthModal()}
                  className="inline-flex items-center gap-2 px-2 sm:px-3 py-1.5 rounded border border-gov-primary text-gov-primary bg-light-surface hover:bg-gov-light text-sm font-semibold cursor-pointer"
                >
                  <span className="material-symbols-outlined text-lg text-gov-blue" aria-hidden="true">
                    login
                  </span>
                  <span>Sign In / Register</span>
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/profile"
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-gov-primary text-gov-primary bg-light-surface hover:bg-gov-light text-sm font-semibold"
                >
                  <span className="material-symbols-outlined text-lg text-gov-blue" aria-hidden="true">
                    person
                  </span>
                  <span className="hidden sm:inline">{displayName}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Sign out to Guest Mode"
                  className="px-2.5 py-1.5 rounded border border-gov-grey text-gov-text hover:bg-gov-light text-xs font-medium cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Primary Navigation Bar (#026A91, active underlined #71C9CD) */}
        <nav aria-label="Primary" className="bg-gov-primary text-on-gov-primary">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 gap-1 sm:flex sm:items-center sm:gap-2">
            <Link
              href="/"
              aria-current={isBrowse ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center px-2 py-2 text-center text-xs sm:px-4 sm:py-3 sm:text-sm border-b-4 whitespace-normal sm:whitespace-nowrap transition-colors ${
                isBrowse
                  ? "border-gov-teal font-semibold text-on-gov-primary"
                  : "border-transparent hover:bg-navy font-medium text-on-gov-primary"
              }`}
            >
              Browse Schemes
            </Link>
            <Link
              href="/check"
              aria-current={isCheck ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center px-2 py-2 text-center text-xs sm:px-4 sm:py-3 sm:text-sm border-b-4 whitespace-normal sm:whitespace-nowrap transition-colors ${
                isCheck
                  ? "border-gov-teal font-semibold text-on-gov-primary"
                  : "border-transparent hover:bg-navy font-medium text-on-gov-primary"
              }`}
            >
              Check Eligibility
            </Link>
            <Link
              href="/sahayak"
              aria-current={isSahayak ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center px-2 py-2 text-center text-xs sm:px-4 sm:py-3 sm:text-sm border-b-4 whitespace-normal sm:whitespace-nowrap transition-colors ${
                isSahayak
                  ? "border-gov-teal font-semibold text-on-gov-primary"
                  : "border-transparent hover:bg-navy font-medium text-on-gov-primary"
              }`}
            >
              Sahayak AI
            </Link>
            <Link
              href="/profile#saved"
              className="flex min-h-11 items-center justify-center px-2 py-2 text-center text-xs sm:px-4 sm:py-3 sm:text-sm border-b-4 border-transparent hover:bg-navy font-medium text-on-gov-primary whitespace-normal sm:whitespace-nowrap transition-colors"
            >
              Saved Schemes
            </Link>
            <Link
              href="/profile"
              aria-current={isProfile ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center px-2 py-2 text-center text-xs sm:px-4 sm:py-3 sm:text-sm border-b-4 whitespace-normal sm:whitespace-nowrap transition-colors ${
                isProfile
                  ? "border-gov-teal font-semibold text-on-gov-primary"
                  : "border-transparent hover:bg-navy font-medium text-on-gov-primary"
              }`}
            >
              Citizen Profile
            </Link>
            <Link
              href="/evaluation"
              aria-current={isEval ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center px-2 py-2 text-center text-xs sm:px-4 sm:py-3 sm:text-sm border-b-4 whitespace-normal sm:whitespace-nowrap transition-colors ${
                isEval
                  ? "border-gov-teal font-semibold text-on-gov-primary"
                  : "border-transparent hover:bg-navy font-medium text-on-gov-primary"
              }`}
            >
              Evaluation Report
            </Link>
          </div>
        </nav>

        {/* Official Scrolling Announcements Ticker */}
        <div className="bg-gov-light border-b border-gov-grey overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center h-9 gap-3">
            <span className="px-2 py-0.5 rounded bg-navy text-on-navy text-[11px] font-semibold uppercase tracking-wide shrink-0">
              Updates
            </span>
            <div className="sevarth-ticker flex-1 overflow-hidden relative">
              <div className="sevarth-ticker-track gap-8 text-xs font-medium text-navy whitespace-nowrap">
                <span>
                  • PM Surya Ghar: Muft Bijli Yojana rooftop solar subsidy applications open (up to ₹78,000)
                </span>
                <span>
                  • PM-KISAN: Complete mandatory e-KYC via OTP or nearest CSC for upcoming installment
                </span>
                <span>
                  • Use Sahayak AI with Voice (Mic) in 11 Indian languages for instant scheme &amp; document help
                </span>
                <span>
                  • Scan your certificates in Citizen Profile to auto-match schemes &amp; checklists
                </span>
                <span aria-hidden="true">
                  • PM Surya Ghar: Muft Bijli Yojana rooftop solar subsidy applications open (up to ₹78,000)
                </span>
                <span aria-hidden="true">
                  • PM-KISAN: Complete mandatory e-KYC via OTP or nearest CSC for upcoming installment
                </span>
              </div>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
