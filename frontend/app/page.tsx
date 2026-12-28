import { BrowseClient } from "../components/browse-client";
import { Suspense } from "react";

export default function Home() {
  return <Suspense fallback={<main className="page-width page-state">Loading Sevarth…</main>}><BrowseClient /></Suspense>;
}
