"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SahayakLauncher() {
  const pathname = usePathname();
  if (pathname === "/sahayak") return null;

  return (
    <Link
      href="/sahayak"
      aria-label="Open Sahayak scheme assistant"
      className="fixed bottom-5 right-[84px] z-40 inline-flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-navy to-gov-primary text-white shadow-[0_10px_28px_-6px_rgba(10,37,64,0.4)] ring-1 ring-white/25 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_32px_-6px_rgba(10,37,64,0.5)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gov-primary/40 sm:bottom-6 sm:right-24 sm:w-auto sm:gap-2 sm:px-5"
    >
      <span className="material-symbols-outlined text-[20px] text-gov-teal" aria-hidden="true">
        auto_awesome
      </span>
      <span className="hidden text-[13px] font-semibold tracking-tight sm:inline">
        Ask Sahayak
      </span>
    </Link>
  );
}
