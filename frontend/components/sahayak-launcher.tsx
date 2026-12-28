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
      className="fixed bottom-4 right-4 z-40 inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-gov-primary text-on-gov-primary shadow-xl transition hover:-translate-y-0.5 hover:bg-navy hover:text-white focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-gov-primary sm:bottom-5 sm:right-5 sm:h-14 sm:w-auto sm:justify-start sm:gap-2 sm:px-4"
    >
      <span className="material-symbols-outlined text-2xl" aria-hidden="true">forum</span>
      <span className="hidden text-sm font-semibold sm:inline">Ask Sahayak</span>
    </Link>
  );
}
