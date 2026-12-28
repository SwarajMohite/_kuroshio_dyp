"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { fetchMeta, fetchSchemes } from "../lib/api";
import { EMPTY_SAVED_SCHEMES } from "../lib/storage";
import { useStoredValue } from "../lib/use-stored-value";
import type { Scheme, SchemeMeta, SchemeResults } from "../lib/types";
import { SaveSchemeButton } from "./save-scheme-button";

const EMPTY_RESULTS: SchemeResults = { items: [], total: 0, page: 1, page_size: 18 };

function SchemeCard({ scheme }: { scheme: Scheme }) {
  return (
    <article className="scheme-card">
      <div className="card-topline">
        <span className="tag">{scheme.category}</span>
        <SaveSchemeButton slug={scheme.slug} />
      </div>
      <h3><Link href={`/schemes/${encodeURIComponent(scheme.slug)}`}>{scheme.name}</Link></h3>
      <p className="scheme-level">{scheme.level} coverage · supplied dataset</p>
      <p className="card-description">{scheme.details || "The supplied dataset has no description for this scheme."}</p>
      <div className="card-bottom">
        <span>{scheme.benefits ? scheme.benefits.slice(0, 105) : "Benefit details not listed"}</span>
        <Link className="text-link" href={`/schemes/${encodeURIComponent(scheme.slug)}`}>
          View details <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  );
}

export function BrowseClient() {
  const searchParams = useSearchParams();
  const [meta, setMeta] = useState<SchemeMeta | null>(null);
  const [results, setResults] = useState<SchemeResults>(EMPTY_RESULTS);
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [level, setLevel] = useState("");
  const [category, setCategory] = useState("");
  const [location, setLocation] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const savedSchemes = useStoredValue("sevarth:v1:saved-schemes", EMPTY_SAVED_SCHEMES);
  const [activeBrowse, setActiveBrowse] = useState<"categories" | "central" | "state">("categories");

  useEffect(() => {
    fetchMeta().then(setMeta).catch((reason: Error) => setError(reason.message));
  }, []);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), page_size: "18" });
    if (query.trim()) params.set("q", query.trim());
    if (level) params.set("level", level);
    if (category) params.set("category", category);
    if (location.trim()) params.set("location", location.trim());
    try {
      setResults(await fetchSchemes(params));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load schemes.");
    } finally {
      setBusy(false);
    }
  }, [category, level, location, page, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 220);
    return () => window.clearTimeout(timer);
  }, [load]);

  const categories = useMemo(() => (meta?.categories ?? []).slice(0, 8), [meta]);

  function selectBrowse(value: "categories" | "central" | "state") {
    setActiveBrowse(value);
    setCategory("");
    setLevel(value === "central" ? "Central" : value === "state" ? "State" : "");
    setPage(1);
    document.getElementById("scheme-explorer")?.scrollIntoView({ behavior: "smooth" });
  }

  function clearFilters() {
    setQuery("");
    setLevel("");
    setCategory("");
    setLocation("");
    setPage(1);
    window.history.replaceState({}, "", "/");
  }

  return (
    <main>
      <section className="hero">
        <div className="page-width hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">PUBLIC BENEFITS, MADE EASIER TO NAVIGATE</span>
            <h1>Find support that fits <em>your life.</em></h1>
            <p>Browse central and state scheme records, understand what they say, and keep your next steps in one place.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#scheme-explorer">Explore schemes <span aria-hidden="true">↘</span></a>
              <a className="button button-quiet" href="#assistant">Ask Sahayak <span aria-hidden="true">✳</span></a>
            </div>
            <div className="hero-note"><span className="status-dot" /> Search is based on the supplied scheme dataset; coverage and freshness vary.</div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="hero-stamp">A little<br />help goes<br /><b>a long way.</b></div>
            <div className="hero-sun" />
            <div className="hero-card hero-card-one"><span>YOUR NEXT STEP</span><strong>Know what to prepare</strong><i>01 / 03</i></div>
            <div className="hero-card hero-card-two"><span>SEVARTH NOTE</span><strong>Guidance, not a guarantee.</strong><i>✦</i></div>
          </div>
        </div>
      </section>

      <section className="stats-strip page-width" aria-label="Dataset coverage">
        <div><strong>{meta?.total.toLocaleString("en-IN") ?? "—"}</strong><span>scheme records in the supplied dataset</span></div>
        <div><strong>{meta?.levels.Central?.toLocaleString("en-IN") ?? "—"}</strong><span>records marked Central</span></div>
        <div><strong>{meta?.levels.State?.toLocaleString("en-IN") ?? "—"}</strong><span>records marked State</span></div>
        <p>Counts describe dataset records, not verified active schemes.</p>
      </section>

      <section className="browse-section page-width">
        <div className="section-heading">
          <div><span className="eyebrow">A GOOD PLACE TO START</span><h2>Browse by coverage or category</h2></div>
          <span className="section-mark" aria-hidden="true">✳</span>
        </div>
        <div className="browse-tabs" role="tablist" aria-label="Browse scheme records">
          <button role="tab" aria-selected={activeBrowse === "categories"} onClick={() => selectBrowse("categories")}>Popular categories</button>
          <button role="tab" aria-selected={activeBrowse === "central"} onClick={() => selectBrowse("central")}>Central records</button>
          <button role="tab" aria-selected={activeBrowse === "state"} onClick={() => selectBrowse("state")}>State records</button>
        </div>
        {activeBrowse === "categories" ? (
          <div className="category-grid">
            {categories.map((item, index) => (
              <button className="category-tile" key={item.name} onClick={() => { setCategory(item.name); setPage(1); document.getElementById("scheme-explorer")?.scrollIntoView({ behavior: "smooth" }); }}>
                <span className={`category-icon icon-${index}`} aria-hidden="true">{["✿", "↗", "⌂", "✳", "◎", "◈", "✦", "＋"][index]}</span>
                <span><strong>{item.name}</strong><small>{item.count.toLocaleString("en-IN")} dataset records</small></span>
                <span className="tile-arrow" aria-hidden="true">↗</span>
              </button>
            ))}
            {!categories.length && <p className="muted">Category data is not available until the API is running.</p>}
          </div>
        ) : (
          <div className="coverage-callout">
            <span className="coverage-symbol" aria-hidden="true">{activeBrowse === "central" ? "◎" : "⌂"}</span>
            <div><strong>{activeBrowse === "central" ? "Schemes marked Central" : "Schemes marked State"}</strong><p>Filter records by the jurisdiction label supplied in the dataset. State names are not a separate structured field in this file.</p></div>
            <button className="text-link" onClick={() => document.getElementById("scheme-explorer")?.scrollIntoView({ behavior: "smooth" })}>See records →</button>
          </div>
        )}
      </section>

      <section className="explorer-section" id="scheme-explorer">
        <div className="page-width">
          <div className="section-heading explorer-heading">
            <div><span className="eyebrow">SEARCH, THEN CHECK THE SOURCE</span><h2>What are you looking for?</h2><p>Search scheme names and descriptions. Filters reflect the fields present in this dataset.</p></div>
            <Link href="/profile" className="saved-shortcut">☆ <span>Saved schemes</span> <b>{savedSchemes.length}</b></Link>
          </div>
          <div className="filter-panel">
            <label className="filter-search"><span aria-hidden="true">⌕</span><span className="sr-only">Search keyword</span><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Try a benefit, need, or scheme name" /></label>
            <label><span>Coverage</span><select value={level} onChange={(event) => { setLevel(event.target.value); setPage(1); }}><option value="">All coverage</option><option value="Central">Central</option><option value="State">State</option></select></label>
            <label><span>Category</span><select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}><option value="">All categories</option>{meta?.categories.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
            <label><span>State / location keyword</span><input value={location} onChange={(event) => { setLocation(event.target.value); setPage(1); }} placeholder="Search source text" /></label>
            <button className="reset-button" onClick={clearFilters}>Reset</button>
          </div>
          <div className="results-bar"><p>{busy ? "Searching…" : `Showing ${results.items.length} of ${results.total.toLocaleString("en-IN")} matching records`}</p><span>Results are not eligibility decisions</span></div>
          {error ? (
            <div className="notice notice-error"><strong>Could not load scheme records.</strong><p>{error}</p><p>Start the FastAPI backend on port 8000, then refresh this page.</p></div>
          ) : busy && !results.items.length ? (
            <div className="loading-grid">{Array.from({ length: 6 }, (_, i) => <div className="skeleton" key={i} />)}</div>
          ) : results.items.length ? (
            <div className="scheme-grid">{results.items.map((scheme) => <SchemeCard scheme={scheme} key={scheme.slug} />)}</div>
          ) : (
            <div className="empty-state"><span aria-hidden="true">⌕</span><h3>No matching records</h3><p>Try a broader keyword or reset some filters.</p><button className="button button-outline" onClick={clearFilters}>Clear filters</button></div>
          )}
          {results.total > results.page_size && (
            <div className="pagination">
              <button className="button button-outline" disabled={page <= 1 || busy} onClick={() => setPage((value) => value - 1)}>← Previous</button>
              <span>Page {page} of {Math.ceil(results.total / results.page_size)}</span>
              <button className="button button-outline" disabled={page >= Math.ceil(results.total / results.page_size) || busy} onClick={() => setPage((value) => value + 1)}>Next →</button>
            </div>
          )}
        </div>
      </section>

      <section className="how-section page-width" id="assistant">
        <div className="how-intro"><span className="eyebrow">FROM DISCOVERY TO NEXT STEPS</span><h2>Understand first.<br /><em>Prepare with care.</em></h2><p>Sahayak finds relevant passages in the supplied dataset and shows where they came from. It does not decide eligibility or replace official guidance.</p><Link className="text-link" href={results.items[0] ? `/schemes/${encodeURIComponent(results.items[0].slug)}` : "/profile"}>Explore a scheme with Sahayak →</Link></div>
        <div className="how-steps">
          <div><span>01</span><strong>Find a scheme</strong><p>Search by need, category, or coverage label.</p></div>
          <div><span>02</span><strong>Check the details</strong><p>Review the source text and note what is missing.</p></div>
          <div><span>03</span><strong>Save your next steps</strong><p>Keep schemes and checklists in this browser profile.</p></div>
        </div>
      </section>
      <footer className="site-footer"><div className="page-width"><strong>Sevarth</strong><span>Guidance only. Verify scheme details with the official department before applying.</span><Link href="/profile">Open your profile →</Link></div></footer>
    </main>
  );
}
