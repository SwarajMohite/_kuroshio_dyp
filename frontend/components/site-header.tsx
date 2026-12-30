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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = searchQuery.trim();
    setMobileMenuOpen(false);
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

  const navItems = [
    { href: "/", label: "Browse Schemes", active: isBrowse, icon: "grid_view" },
    { href: "/check", label: "Check Eligibility", active: isCheck, icon: "fact_check" },
    { href: "/sahayak", label: "Sahayak AI", active: isSahayak, icon: "auto_awesome" },
    { href: "/profile", label: "Profile", active: isProfile, icon: "person" },
    { href: "/evaluation", label: "Evaluation", active: isEval, icon: "analytics" },
  ];

  return (
    <>
      {/* Slim Official Utility Strip (scrolls away cleanly) */}
      <div className="bg-navy text-slate-200 border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-9 flex items-center justify-between gap-3 text-[11px] font-medium tracking-wide">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-gov-teal shrink-0" aria-hidden="true" />
            <span className="truncate">
              Government Welfare Access Portal
              <span className="hidden md:inline text-slate-400">
                {" "}
                &nbsp;•&nbsp; GIGW 3.0 &amp; WCAG 2.1 AA Compliant
              </span>
            </span>
          </div>
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <span className="hidden sm:inline text-slate-300">
              USSD: <span className="font-mono text-white">*99*738#</span>
              <span className="mx-2 text-slate-500">|</span>
              Helpline: <span className="font-mono text-white">1800-11-7382</span>
            </span>
            <label htmlFor="lang-select" className="sr-only">
              Select language
            </label>
            <div className="relative flex items-center">
              <span
                className="material-symbols-outlined text-[14px] text-slate-300 pointer-events-none mr-1"
                aria-hidden="true"
              >
                translate
              </span>
              <select
                id="lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value as Language)}
                className="notranslate bg-white/10 hover:bg-white/15 border border-white/15 rounded-md px-2 py-0.5 text-white text-[11px] font-medium cursor-pointer focus:outline-none focus:border-gov-teal"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-navy text-white">
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main Sticky Navigation Bar */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-30 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2.5 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gov-primary"
            >
              <span className="w-9 h-9 rounded-lg bg-gradient-to-br from-navy to-gov-primary text-white flex items-center justify-center shadow-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  account_balance
                </span>
              </span>
              <span className="flex flex-col">
                <span className="font-headline text-lg font-bold text-navy leading-none tracking-tight">
                  Sevarth
                </span>
                <span className="text-[10px] font-medium text-slate-500 mt-0.5 tracking-wide uppercase">
                  Citizen Welfare
                </span>
              </span>
            </Link>

            {/* Primary Navigation (Desktop) */}
            <nav aria-label="Primary" className="hidden lg:flex items-center gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  className={`px-3 py-2 rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors ${
                    item.active
                      ? "bg-gov-sky text-gov-primary font-semibold"
                      : "text-slate-600 hover:text-navy hover:bg-slate-100/80"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          {/* Search + Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <form
              onSubmit={handleSearch}
              role="search"
              className="hidden xl:flex items-center relative w-64"
            >
              <label htmlFor="header-search" className="sr-only">
                Enter scheme name to search
              </label>
              <span
                className="material-symbols-outlined text-[18px] text-slate-400 absolute left-3 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                id="header-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search schemes..."
                className="w-full h-9 pl-9 pr-9 rounded-lg bg-slate-50 border border-slate-200 text-navy placeholder:text-slate-400 text-[13px] hover:bg-white focus:bg-white"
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
                className={`absolute right-2 flex items-center justify-center p-1 rounded-md cursor-pointer transition-colors ${
                  listening
                    ? "text-light-error animate-pulse bg-red-50"
                    : "text-slate-400 hover:text-gov-primary hover:bg-slate-100"
                }`}
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  {listening ? "mic_off" : "mic"}
                </span>
              </button>
            </form>

            {isGuest ? (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-[11px] font-medium text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Guest
                </span>
                <button
                  type="button"
                  onClick={() => openAuthModal()}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-navy text-white hover:bg-gov-primary text-[13px] font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    login
                  </span>
                  <span className="hidden sm:inline">Sign In</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/profile"
                  className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-white text-navy hover:border-gov-primary hover:bg-slate-50 text-[13px] font-semibold transition-colors"
                >
                  <span className="w-5 h-5 rounded-full bg-gov-sky text-gov-primary flex items-center justify-center">
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      person
                    </span>
                  </span>
                  <span className="hidden sm:inline max-w-[120px] truncate">{displayName}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Sign out to Guest Mode"
                  className="hidden sm:inline-flex items-center h-9 px-3 rounded-lg border border-slate-200 text-slate-600 hover:text-navy hover:bg-slate-50 text-[12px] font-medium transition-colors cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            )}

            {/* Mobile Menu Toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-navy hover:bg-slate-50 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {mobileMenuOpen ? "close" : "menu"}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-col gap-3 shadow-lg">
            <form onSubmit={handleSearch} role="search" className="relative flex items-center">
              <span
                className="material-symbols-outlined text-[18px] text-slate-400 absolute left-3 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search schemes..."
                className="w-full h-10 pl-9 pr-10 rounded-lg bg-slate-50 border border-slate-200 text-sm text-navy"
              />
              <button
                type="submit"
                aria-label="Search schemes"
                className="absolute right-2.5 text-gov-primary p-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </form>
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  aria-current={item.active ? "page" : undefined}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    item.active
                      ? "bg-gov-sky text-gov-primary font-semibold"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </Link>
              ))}
              <Link
                href="/profile#saved"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  bookmark
                </span>
                <span>Saved Schemes</span>
              </Link>
              {!isGuest && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void signOut();
                  }}
                  className="mt-1 flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-50 text-left cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    logout
                  </span>
                  <span>Sign out</span>
                </button>
              )}
            </nav>
          </div>
        )}
      </header>

      {/* Subtle Announcements Ticker (non-sticky so scrolled reading stays uncluttered) */}
      <div className="bg-white border-b border-slate-200/80 overflow-hidden no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center h-9 gap-3">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-gov-sky text-gov-primary text-[10px] font-bold uppercase tracking-wider shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-gov-primary" aria-hidden="true" />
            Updates
          </span>
          <div className="sevarth-ticker flex-1 overflow-hidden relative">
            <div className="sevarth-ticker-track gap-10 text-xs font-medium text-slate-600 whitespace-nowrap">
              <span>
                PM Surya Ghar: Muft Bijli Yojana rooftop solar subsidy applications open (up to ₹78,000)
              </span>
              <span className="text-slate-300" aria-hidden="true">•</span>
              <span>
                PM-KISAN: Complete mandatory e-KYC via OTP or nearest CSC for upcoming installment
              </span>
              <span className="text-slate-300" aria-hidden="true">•</span>
              <span>
                Use Sahayak AI with Voice (Mic) in 11 Indian languages for instant scheme &amp; document help
              </span>
              <span className="text-slate-300" aria-hidden="true">•</span>
              <span>
                Scan your certificates in Citizen Profile to auto-match schemes &amp; checklists
              </span>
              <span className="text-slate-300" aria-hidden="true">•</span>
              <span aria-hidden="true">
                PM Surya Ghar: Muft Bijli Yojana rooftop solar subsidy applications open (up to ₹78,000)
              </span>
              <span className="text-slate-300" aria-hidden="true">•</span>
              <span aria-hidden="true">
                PM-KISAN: Complete mandatory e-KYC via OTP or nearest CSC for upcoming installment
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
