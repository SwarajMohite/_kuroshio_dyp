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
      className="fixed bottom-5 right-5 z-40 inline-flex min-h-14 items-center gap-2 rounded-full border-2 border-white bg-gov-primary px-4 text-on-gov-primary shadow-xl transition hover:-translate-y-0.5 hover:bg-navy hover:text-white focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-gov-primary"
    >
      <span className="material-symbols-outlined text-2xl" aria-hidden="true">forum</span>
      <span className="text-sm font-semibold">Ask Sahayak</span>
    </Link>
  );
}
