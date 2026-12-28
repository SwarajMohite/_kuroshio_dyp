import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="bg-navy text-gov-light mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div className="flex flex-col gap-2">
          <span className="font-headline text-xl font-semibold text-on-navy">
            Sevarth
          </span>
          <p className="text-sm text-gov-light">
            Government benefits, without the barriers. Inclusive digital &amp; offline access grounded in scheme records.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-on-navy">Quick Links</span>
          <Link href="/" className="text-sm text-gov-sky hover:underline">
            Browse Schemes
          </Link>
          <Link href="/sahayak" className="text-sm text-gov-sky hover:underline">
            Sahayak RAG Assistant
          </Link>
          <Link href="/profile" className="text-sm text-gov-sky hover:underline">
            Citizen Profile &amp; Vault
          </Link>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-on-navy">Offline Channels</span>
          <span className="text-sm text-gov-light">
            USSD Code: <span className="font-mono font-semibold text-on-navy">*99*738#</span>
          </span>
          <span className="text-sm text-gov-light">
            Toll-Free Voice: <span className="font-mono font-semibold text-on-navy">1800-11-7382</span>
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-on-navy">Get in touch</span>
          <span className="text-sm text-gov-light">
            Nearest Common Service Centre (CSC)
          </span>
          <span className="text-sm text-gov-light">
            Mon–Sun • 24/7 Sahayak Support
          </span>
        </div>
      </div>
    </footer>
  );
}
