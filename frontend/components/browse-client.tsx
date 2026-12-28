"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { fetchMeta, fetchSchemes, suggestSchemes } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useVoice } from "../lib/use-voice";
import {
  DOCUMENTS_KEY,
  EMPTY_DOCUMENTS,
  EMPTY_PROFILE,
  EMPTY_SAVED_SCHEMES,
  PROFILE_KEY,
  SAVED_KEY,
} from "../lib/storage";
import { useStoredValue } from "../lib/use-stored-value";
import type {
  Scheme,
  SchemeMeta,
  SchemeResults,
  SuggestMatch,
} from "../lib/types";
import { SaveSchemeButton } from "./save-scheme-button";

const EMPTY_RESULTS: SchemeResults = {
  items: [],
  total: 0,
  page: 1,
  page_size: 18,
};

const CATEGORY_ICONS = [
  "agriculture",
  "school",
  "health_and_safety",
  "storefront",
  "home",
  "family_restroom",
  "diversity_3",
  "engineering",
  "payments",
  "public",
  "verified",
  "volunteer_activism",
];

function SchemeCard({
  scheme,
  matchReasons,
}: {
  scheme: Scheme;
  matchReasons?: string[];
}) {
  return (
    <article className="h-full min-w-0 bg-light-surface border border-gov-grey rounded p-4 sm:p-6 flex flex-col justify-between gap-4 hover:border-gov-primary transition-colors">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="px-2.5 py-1 rounded bg-gov-light border border-gov-grey text-navy text-xs font-medium truncate max-w-[70%]">
            {scheme.category}
          </span>
          <SaveSchemeButton slug={scheme.slug} />
        </div>

        <div>
          <h3 className="font-headline text-lg font-semibold text-navy leading-snug break-words">
            <Link
              href={`/schemes/${encodeURIComponent(scheme.slug)}`}
              className="hover:text-gov-primary hover:underline"
            >
              {scheme.name}
            </Link>
          </h3>
          <p className="text-xs text-gov-text mt-1">
            {scheme.level} Scheme {scheme.tags ? `• ${scheme.tags}` : ""}
          </p>
        </div>

        {matchReasons && matchReasons.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {matchReasons.slice(0, 3).map((reason) => (
              <span
                key={reason}
                className="px-2 py-0.5 rounded bg-success-container text-on-success-container text-xs font-medium"
              >
                {reason}
              </span>
            ))}
          </div>
        )}

        <p className="text-sm text-gov-text line-clamp-3 break-words">
          {scheme.details || "Open details to view full eligibility and benefits."}
        </p>
      </div>

      <footer className="pt-4 border-t border-gov-grey flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-xs font-semibold text-light-secondary line-clamp-2 max-w-full break-words sm:max-w-[55%]">
          {scheme.benefits
            ? scheme.benefits.slice(0, 90)
            : "Benefit details in record"}
        </span>
        <Link
          href={`/schemes/${encodeURIComponent(scheme.slug)}`}
          className="inline-flex w-full items-center justify-center gap-1.5 px-3.5 py-2 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold transition-colors sm:w-auto sm:shrink-0"
        >
          <span>View Details</span>
          <span className="material-symbols-outlined text-base" aria-hidden="true">
            arrow_forward
          </span>
        </Link>
      </footer>
    </article>
  );
}

export function BrowseClient() {
  const searchParams = useSearchParams();
  const { language, isGuest } = useAuth();
  const { listening, startListening, stopListening } = useVoice();
  const profile = useStoredValue(PROFILE_KEY, EMPTY_PROFILE);
  const vaultDocs = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);
  const [meta, setMeta] = useState<SchemeMeta | null>(null);
  const [results, setResults] = useState<SchemeResults>(EMPTY_RESULTS);
  const urlQuery = searchParams.get("q") ?? "";
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  const [query, setQuery] = useState(urlQuery);
  const [level, setLevel] = useState("");
  const [category, setCategory] = useState("");
  const [location, setLocation] = useState("");
  const [tag, setTag] = useState("");
  const [benefit, setBenefit] = useState("");
  const [page, setPage] = useState(1);
  if (urlQuery !== prevUrlQuery) {
    setPrevUrlQuery(urlQuery);
    setQuery(urlQuery);
    setPage(1);
  }
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [activeBrowse, setActiveBrowse] = useState<
    "categories" | "states" | "tags"
  >("categories");

  // Quick Suggest / Eligibility Matcher
  const [suggestMode, setSuggestMode] = useState(false);
  const [occupation, setOccupation] = useState("");
  const [income, setIncome] = useState("");
  const [suggestResults, setSuggestResults] = useState<SuggestMatch[] | null>(
    null,
  );
  const [suggestBusy, setSuggestBusy] = useState(false);

  const savedSchemes = useStoredValue(SAVED_KEY, EMPTY_SAVED_SCHEMES);

  useEffect(() => {
    fetchMeta()
      .then(setMeta)
      .catch((reason: Error) => setError(reason.message));
  }, []);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    const params = new URLSearchParams({
      page: String(page),
      page_size: "18",
    });
    if (query.trim()) params.set("q", query.trim());
    if (level) params.set("level", level);
    if (category) params.set("category", category);
    if (location.trim()) params.set("location", location.trim());
    if (tag.trim()) params.set("tag", tag.trim());
    if (benefit.trim()) params.set("benefit", benefit.trim());

    try {
      setResults(await fetchSchemes(params));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not load schemes.",
      );
    } finally {
      setBusy(false);
    }
  }, [benefit, category, level, location, page, query, tag]);

  useEffect(() => {
    if (suggestMode) return;
    const timer = window.setTimeout(() => void load(), 200);
    return () => window.clearTimeout(timer);
  }, [load, suggestMode]);

  async function runSuggest() {
    setSuggestBusy(true);
    setError("");
    try {
      const res = await suggestSchemes({
        state: location || (!isGuest ? profile.state : ""),
        category,
        occupation: occupation || (!isGuest ? profile.occupation : ""),
        income: income || (!isGuest ? profile.annualIncome : ""),
        query,
        documents: !isGuest ? vaultDocs.map((d) => d.name) : [],
        limit: 12,
      });
      setSuggestResults(res.items);
      setSuggestMode(true);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not run matcher.",
      );
    } finally {
      setSuggestBusy(false);
    }
  }

  function resetFilters() {
    setQuery("");
    setLevel("");
    setCategory("");
    setLocation("");
    setTag("");
    setBenefit("");
    setOccupation("");
    setIncome("");
    setSuggestMode(false);
    setSuggestResults(null);
    setPage(1);
    window.history.replaceState({}, "", "/");
  }

  const topCategories = useMemo(
    () => (meta?.categories ?? []).slice(0, 6),
    [meta],
  );
  const topStates = useMemo(() => (meta?.states ?? []).slice(0, 12), [meta]);
  const topTags = useMemo(() => (meta?.top_tags ?? []).slice(0, 12), [meta]);

  return (
    <main className="flex-1 flex flex-col">
      {/* Hero / Banner (#84C5E2 with #0B2E42 text) */}
      <section className="bg-gov-sky text-on-gov-sky border-b border-gov-grey">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12 flex flex-col gap-8">
          <div className="max-w-[720px] mx-auto text-center flex flex-col items-center gap-4">
            <span className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy text-xs font-medium">
              #GOVERNMENTSCHEMES • #SCHEMESFORYOU
            </span>
            <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold text-navy text-balance">
              {language === "hi"
                ? "एक मंच, सभी सरकारी योजनाएं और सहायता"
                : "One Platform, Endless Government Benefits"}
            </h1>
            <p className="text-base text-navy text-pretty max-w-[720px]">
              {language === "hi"
                ? "योजना खोजें, पात्रता जांचें और सहायक AI से दस्तावेज़ों की सूची प्राप्त करें।"
                : "Search, filter, and check your eligibility across Central and State welfare schemes with Sahayak RAG AI guidance."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <a
                href="#scheme-explorer"
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded bg-gov-primary text-on-gov-primary hover:bg-navy transition-colors font-semibold"
              >
                <span>Find Schemes For You</span>
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  arrow_forward
                </span>
              </a>
              <Link
                href="/sahayak"
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded bg-light-surface border border-gov-primary text-gov-primary hover:bg-gov-light transition-colors font-semibold"
              >
                <span className="material-symbols-outlined text-lg text-gov-blue" aria-hidden="true">
                  auto_awesome
                </span>
                <span>Ask Sahayak RAG</span>
              </Link>
            </div>
          </div>

          {/* 3 Stat Cards (White + #C5C8CF border) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-4xl mx-auto w-full">
            <div className="bg-light-surface border border-gov-grey rounded p-4 sm:p-6 text-center flex flex-col gap-1">
              <span className="font-display text-3xl md:text-4xl font-semibold text-navy tabular-nums">
                {meta ? meta.total.toLocaleString("en-IN") : "3,400"}
              </span>
              <span className="text-sm font-medium text-gov-text">
                Total Welfare Schemes
              </span>
            </div>
            <div className="bg-light-surface border border-gov-grey rounded p-4 sm:p-6 text-center flex flex-col gap-1">
              <span className="font-display text-3xl md:text-4xl font-semibold text-navy tabular-nums">
                {meta?.levels?.Central
                  ? meta.levels.Central.toLocaleString("en-IN")
                  : "541"}
              </span>
              <span className="text-sm font-medium text-gov-text">
                Central Schemes
              </span>
            </div>
            <div className="bg-light-surface border border-gov-grey rounded p-4 sm:p-6 text-center flex flex-col gap-1">
              <span className="font-display text-3xl md:text-4xl font-semibold text-navy tabular-nums">
                {meta?.levels?.State
                  ? meta.levels.State.toLocaleString("en-IN")
                  : "2,859"}
              </span>
              <span className="text-sm font-medium text-gov-text">
                States &amp; UTs Schemes
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Tabbed Browse by Categories / States / Tags (White Section) */}
      <section aria-labelledby="browse-heading" className="bg-light-surface py-10">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
          <div className="flex flex-col items-center text-center gap-4">
            <div
              className="inline-flex flex-wrap justify-center max-w-full items-center gap-1 p-1 rounded bg-gov-light border border-gov-grey"
              role="tablist"
              aria-label="Browse by"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeBrowse === "categories"}
                onClick={() => setActiveBrowse("categories")}
                className={`px-4 py-2 rounded text-sm font-medium cursor-pointer ${
                  activeBrowse === "categories"
                    ? "bg-gov-primary text-on-gov-primary"
                    : "text-gov-text hover:bg-light-surface"
                }`}
              >
                Categories
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeBrowse === "states"}
                onClick={() => setActiveBrowse("states")}
                className={`px-4 py-2 rounded text-sm font-medium cursor-pointer ${
                  activeBrowse === "states"
                    ? "bg-gov-primary text-on-gov-primary"
                    : "text-gov-text hover:bg-light-surface"
                }`}
              >
                States / UTs
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeBrowse === "tags"}
                onClick={() => setActiveBrowse("tags")}
                className={`px-4 py-2 rounded text-sm font-medium cursor-pointer ${
                  activeBrowse === "tags"
                    ? "bg-gov-primary text-on-gov-primary"
                    : "text-gov-text hover:bg-light-surface"
                }`}
              >
                Target Groups &amp; Tags
              </button>
            </div>
            <h2
              id="browse-heading"
              className="font-headline text-2xl md:text-3xl font-semibold text-navy"
            >
              {activeBrowse === "categories"
                ? "Find schemes based on categories"
                : activeBrowse === "states"
                  ? "Browse schemes by State / UT mentions"
                  : "Browse by target group & scheme tags"}
            </h2>
          </div>

          {activeBrowse === "categories" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              {topCategories.map((item, idx) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    setSuggestMode(false);
                    setCategory(item.name);
                    setPage(1);
                    document
                      .getElementById("scheme-explorer")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="bg-light-surface border border-gov-grey hover:border-gov-primary rounded p-4 flex flex-col items-center text-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="w-12 h-12 rounded bg-gov-light text-gov-blue flex items-center justify-center">
                    <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                      {CATEGORY_ICONS[idx % CATEGORY_ICONS.length]}
                    </span>
                  </span>
                  <span className="text-xs font-medium text-light-secondary">
                    {item.count.toLocaleString("en-IN")} Schemes
                  </span>
                  <span className="font-semibold text-sm text-navy line-clamp-2">
                    {item.name}
                  </span>
                </button>
              ))}
            </div>
          )}

          {activeBrowse === "states" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {topStates.map((st) => (
                <button
                  key={st.name}
                  type="button"
                  onClick={() => {
                    setSuggestMode(false);
                    setLocation(st.name);
                    setPage(1);
                    document
                      .getElementById("scheme-explorer")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="p-4 rounded bg-light-surface border border-gov-grey hover:border-gov-primary text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-semibold text-navy">{st.name}</span>
                  <span className="text-xs font-medium text-light-secondary">
                    {st.count}
                  </span>
                </button>
              ))}
            </div>
          )}

          {activeBrowse === "tags" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {topTags.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => {
                    setSuggestMode(false);
                    setTag(t.name);
                    setPage(1);
                    document
                      .getElementById("scheme-explorer")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="p-4 rounded bg-light-surface border border-gov-grey hover:border-gov-primary text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-semibold text-navy">{t.name}</span>
                  <span className="text-xs font-medium text-light-secondary">
                    {t.count}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Search, Fill & Filter Explorer (Alternate #EDEEF0 Section) */}
      <section
        id="scheme-explorer"
        aria-labelledby="explorer-heading"
        className="bg-gov-light border-y border-gov-grey py-10"
      >
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
          <div className="bg-light-surface border border-gov-grey rounded p-4 sm:p-6 flex flex-col gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2
                  id="explorer-heading"
                  className="font-headline text-2xl font-semibold text-navy"
                >
                  Search, fill your details &amp; filter schemes
                </h2>
                <p className="text-sm text-gov-text">
                  Filter across Central &amp; State schemes by coverage, state, category, benefit type, or target group.
                </p>
              </div>
              <button
                type="button"
                onClick={resetFilters}
                className="self-start sm:self-auto text-sm font-medium text-gov-primary hover:underline cursor-pointer"
              >
                Reset all filters
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="filter-query"
                  className="block text-sm font-semibold text-navy mb-1"
                >
                  Keyword (or Voice)
                </label>
                <div className="relative">
                  <input
                    id="filter-query"
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setSuggestMode(false);
                      setQuery(e.target.value);
                      setPage(1);
                    }}
                    placeholder="e.g. Farmer, Scholarship, ₹6000"
                    className="w-full h-11 pl-3 pr-10 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      listening
                        ? stopListening()
                        : startListening((text) => {
                            setSuggestMode(false);
                            setQuery(text);
                            setPage(1);
                          })
                    }
                    aria-label={listening ? "Stop voice input" : "Speak keyword"}
                    className={`absolute right-2.5 top-2.5 cursor-pointer ${
                      listening ? "text-light-error animate-pulse" : "text-gov-blue hover:text-navy"
                    }`}
                  >
                    <span className="material-symbols-outlined text-xl" aria-hidden="true">
                      {listening ? "mic_off" : "mic"}
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="filter-level"
                  className="block text-sm font-semibold text-navy mb-1"
                >
                  Coverage Level
                </label>
                <select
                  id="filter-level"
                  value={level}
                  onChange={(e) => {
                    setSuggestMode(false);
                    setLevel(e.target.value);
                    setPage(1);
                  }}
                  className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                >
                  <option value="">All Levels (Central &amp; State)</option>
                  <option value="Central">Central</option>
                  <option value="State">State / UT</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-state"
                  className="block text-sm font-semibold text-navy mb-1"
                >
                  State / UT
                </label>
                <select
                  id="filter-state"
                  value={location}
                  onChange={(e) => {
                    setSuggestMode(false);
                    setLocation(e.target.value);
                    setPage(1);
                  }}
                  className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                >
                  <option value="">All States &amp; UTs</option>
                  {(meta?.states ?? []).map((st) => (
                    <option key={st.name} value={st.name}>
                      {st.name} ({st.count})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-category"
                  className="block text-sm font-semibold text-navy mb-1"
                >
                  Category
                </label>
                <select
                  id="filter-category"
                  value={category}
                  onChange={(e) => {
                    setSuggestMode(false);
                    setCategory(e.target.value);
                    setPage(1);
                  }}
                  className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                >
                  <option value="">All Categories</option>
                  {(meta?.categories ?? []).map((cat) => (
                    <option key={cat.name} value={cat.name}>
                      {cat.name} ({cat.count})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-benefit"
                  className="block text-sm font-semibold text-navy mb-1"
                >
                  Benefit Type
                </label>
                <select
                  id="filter-benefit"
                  value={benefit}
                  onChange={(e) => {
                    setSuggestMode(false);
                    setBenefit(e.target.value);
                    setPage(1);
                  }}
                  className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                >
                  <option value="">Any Benefit</option>
                  <option value="scholarship">Scholarship / Stipend</option>
                  <option value="loan">Loan / Credit</option>
                  <option value="pension">Pension</option>
                  <option value="insurance">Insurance</option>
                  <option value="subsidy">Subsidy / Grant</option>
                  <option value="financial assistance">Financial Assistance</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-tag"
                  className="block text-sm font-semibold text-navy mb-1"
                >
                  Target Group / Tag
                </label>
                <select
                  id="filter-tag"
                  value={tag}
                  onChange={(e) => {
                    setSuggestMode(false);
                    setTag(e.target.value);
                    setPage(1);
                  }}
                  className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                >
                  <option value="">All Tags</option>
                  {(meta?.top_tags ?? []).map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Eligibility / Scheme Suggester Bar */}
            <div className="pt-4 border-t border-gov-grey flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                <div>
                  <label
                    htmlFor="suggest-occupation"
                    className="block text-xs font-semibold text-navy mb-1"
                  >
                    Occupation / Role (for Smart Suggest)
                  </label>
                  <input
                    id="suggest-occupation"
                    type="text"
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    placeholder="e.g. Farmer, Student, Fisherman, Women"
                    className="w-full h-10 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                  />
                </div>
                <div>
                  <label
                    htmlFor="suggest-income"
                    className="block text-xs font-semibold text-navy mb-1"
                  >
                    Income Tier
                  </label>
                  <select
                    id="suggest-income"
                    value={income}
                    onChange={(e) => setIncome(e.target.value)}
                    className="w-full h-10 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                  >
                    <option value="">Any Income</option>
                    <option value="low">Low Income / BPL / EWS</option>
                    <option value="2,00,000">Under ₹2 Lakh</option>
                    <option value="5,00,000">Under ₹5 Lakh</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runSuggest()}
                  disabled={suggestBusy}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded bg-navy text-on-navy hover:bg-gov-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    auto_awesome
                  </span>
                  <span>{suggestBusy ? "Matching..." : "Suggest Matching Schemes"}</span>
                </button>
                {suggestMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setSuggestMode(false);
                      setSuggestResults(null);
                    }}
                    className="h-10 px-3 rounded border border-gov-grey bg-light-surface text-gov-text text-sm hover:bg-gov-light cursor-pointer"
                  >
                    Back to All
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live Results Count */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-gov-text">
              {suggestMode
                ? `Showing top ${suggestResults?.length ?? 0} matching schemes`
                : busy
                  ? "Searching schemes..."
                  : `Showing ${results.items.length} of ${results.total.toLocaleString("en-IN")} matching schemes`}
            </p>
            <Link
              href="/profile#saved"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-gov-primary hover:underline"
            >
              <span className="material-symbols-outlined text-lg text-gov-blue" aria-hidden="true">
                bookmark
              </span>
              <span>Saved ({savedSchemes.length})</span>
            </Link>
          </div>

          {/* Error or Results Grid */}
          {error ? (
            <div className="bg-light-error-container border border-light-error rounded p-6 text-light-on-error-container">
              <strong className="block font-semibold">
                Could not load scheme records
              </strong>
              <p className="text-sm mt-1">
                {error}. Ensure the FastAPI backend is running on port 8000.
              </p>
            </div>
          ) : suggestMode ? (
            suggestResults && suggestResults.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
                {suggestResults.map((match) => (
                  <SchemeCard
                    key={match.scheme.slug}
                    scheme={match.scheme}
                    matchReasons={match.match_reasons}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-light-surface border border-gov-grey rounded p-8 text-center text-gov-text">
                No strong matches found for those attributes. Try broadening your occupation or state filter.
              </div>
            )
          ) : busy && !results.items.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }, (_, i) => (
                <div
                  key={i}
                  className="h-64 bg-light-surface border border-gov-grey rounded animate-pulse"
                />
              ))}
            </div>
          ) : results.items.length > 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
                {results.items.map((scheme) => (
                  <SchemeCard key={scheme.slug} scheme={scheme} />
                ))}
              </div>

              {results.total > results.page_size && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-4">
                  <button
                    type="button"
                    disabled={page <= 1 || busy}
                    onClick={() => setPage((p) => p - 1)}
                    className="px-2 sm:px-4 py-2 rounded border border-gov-primary bg-light-surface text-gov-primary hover:bg-gov-light disabled:opacity-50 text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    ← Previous
                  </button>
                  <span className="text-xs sm:text-sm font-medium text-center text-navy">
                    Page {page} of {Math.ceil(results.total / results.page_size)}
                  </span>
                  <button
                    type="button"
                    disabled={
                      page >= Math.ceil(results.total / results.page_size) ||
                      busy
                    }
                    onClick={() => setPage((p) => p + 1)}
                    className="px-2 sm:px-4 py-2 rounded border border-gov-primary bg-light-surface text-gov-primary hover:bg-gov-light disabled:opacity-50 text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    Next →
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="bg-light-surface border border-gov-grey rounded p-8 text-center flex flex-col items-center gap-3">
              <p className="text-gov-text">
                No schemes matched your filters. Try resetting filters or asking Sahayak AI.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded bg-gov-primary text-on-gov-primary text-sm font-semibold cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>

      {/* How It Works (White Section) */}
      <section aria-labelledby="how-heading" className="bg-light-surface py-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6 text-center">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-gov-text">How it works</span>
            <h2
              id="how-heading"
              className="font-headline text-2xl md:text-3xl font-semibold text-navy"
            >
              Easy steps to apply for Government Schemes
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col items-center gap-2">
              <span className="w-12 h-12 rounded bg-gov-light text-gov-blue flex items-center justify-center">
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                  edit_note
                </span>
              </span>
              <h3 className="font-semibold text-lg text-navy">1. Filter or Match</h3>
              <p className="text-sm text-gov-text">
                Filter by state, category, benefit, or use Smart Suggest in Guest Mode.
              </p>
            </div>
            <div className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col items-center gap-2">
              <span className="w-12 h-12 rounded bg-gov-light text-gov-blue flex items-center justify-center">
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                  manage_search
                </span>
              </span>
              <h3 className="font-semibold text-lg text-navy">2. Ask Sahayak RAG</h3>
              <p className="text-sm text-gov-text">
                Get cited passages from the scheme record and a document checklist.
              </p>
            </div>
            <div className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col items-center gap-2">
              <span className="w-12 h-12 rounded bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center">
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                  task_alt
                </span>
              </span>
              <h3 className="font-semibold text-lg text-navy">3. Save &amp; Track</h3>
              <p className="text-sm text-gov-text">
                Save checklists locally as a guest, or sign in to sync your Document Vault.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Accordion (Alternate #EDEEF0 Section) */}
      <section
        aria-labelledby="faq-heading"
        className="bg-gov-light border-t border-gov-grey py-10"
      >
        <div className="max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-gov-text">
              Frequently Asked Questions
            </span>
            <h2
              id="faq-heading"
              className="font-headline text-2xl md:text-3xl font-semibold text-navy"
            >
              Quick answers for citizens
            </h2>
          </div>

          <div className="flex flex-col gap-2">
            <details className="bg-light-surface border border-gov-grey rounded p-4">
              <summary className="font-semibold text-navy cursor-pointer">
                What can I do in Guest Mode without creating an account?
              </summary>
              <p className="mt-2 text-sm text-gov-text">
                In Guest Mode you can search and filter all 3,400+ schemes, use the Smart Suggest matcher, ask the Sahayak RAG chatbot questions with source citations, and save schemes and document checklists in your browser.
              </p>
            </details>
            <details className="bg-light-surface border border-gov-grey rounded p-4">
              <summary className="font-semibold text-navy cursor-pointer">
                When do I need to sign in or create an account?
              </summary>
              <p className="mt-2 text-sm text-gov-text">
                To add personal profile details and store your Document Vault securely in Supabase across sessions, create a free account or sign in from the Profile page or header.
              </p>
            </details>
          </div>
        </div>
      </section>
    </main>
  );
}
