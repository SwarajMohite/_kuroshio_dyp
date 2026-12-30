import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="bg-navy text-slate-300 mt-auto border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 text-gov-teal flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                account_balance
              </span>
            </span>
            <span className="font-headline text-lg font-bold text-white tracking-tight">
              Sevarth
            </span>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed max-w-xs">
            Government benefits, without the barriers. Inclusive digital and offline access grounded in verified scheme records.
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
            Platform
          </span>
          <Link href="/" className="text-sm text-slate-200 hover:text-white transition-colors">
            Browse Schemes
          </Link>
          <Link href="/check" className="text-sm text-slate-200 hover:text-white transition-colors">
            Check Eligibility
          </Link>
          <Link href="/sahayak" className="text-sm text-slate-200 hover:text-white transition-colors">
            Sahayak RAG Assistant
          </Link>
          <Link href="/profile" className="text-sm text-slate-200 hover:text-white transition-colors">
            Citizen Profile &amp; Vault
          </Link>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
            Offline Channels
          </span>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="text-slate-300">
              USSD Code:{" "}
              <span className="font-mono font-semibold text-white bg-white/10 px-1.5 py-0.5 rounded text-xs">
                *99*738#
              </span>
            </span>
            <span className="text-slate-300">
              Toll-Free Voice:{" "}
              <span className="font-mono font-semibold text-white bg-white/10 px-1.5 py-0.5 rounded text-xs">
                1800-11-7382
              </span>
            </span>
          </div>
          <span className="text-xs text-slate-400 mt-1">
            Accessible without smartphones or high-speed internet.
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
            Support
          </span>
          <span className="text-sm text-slate-200">
            Nearest Common Service Centre (CSC)
          </span>
          <span className="text-sm text-slate-400">
            Mon–Sun • 24/7 Sahayak AI Support
          </span>
          <Link
            href="/evaluation"
            className="text-xs font-medium text-gov-teal hover:underline mt-1"
          >
            View Evaluation Report →
          </Link>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <span>© 2026 Sevarth Citizen Welfare Platform</span>
          <span>Designed for GIGW 3.0 &amp; WCAG 2.1 AA Accessibility</span>
        </div>
      </div>
    </footer>
  );
}
