import { Suspense } from "react";
import { SchemeDetailClient } from "../../../components/scheme-detail-client";

export default function SchemePage() {
  return (
    <Suspense fallback={<main className="page-width page-state">Loading scheme details…</main>}>
      <SchemeDetailClient />
    </Suspense>
  );
}
