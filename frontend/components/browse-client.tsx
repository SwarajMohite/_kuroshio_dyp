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
    <article className="group h-full min-w-0 bg-white border border-slate-200/90 rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-[0_1px_2px_rgba(10,37,64,0.04)] hover:border-gov-primary/40 hover:shadow-[0_12px_28px_-12px_rgba(10,37,64,0.14)] transition-all duration-200">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-gov-sky text-gov-primary text-[11px] font-semibold truncate max-w-[70%]">
            {scheme.category}
          </span>
          <SaveSchemeButton slug={scheme.slug} />
        </div>

        <div>
          <h3 className="font-headline text-[17px] font-bold text-navy leading-snug break-words group-hover:text-gov-primary transition-colors">
            <Link
              href={`/schemes/${encodeURIComponent(scheme.slug)}`}
              className="hover:underline underline-offset-2"
            >
              {scheme.name}
            </Link>
          </h3>
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" aria-hidden="true" />
              {scheme.level} Scheme
            </span>
            {scheme.tags && (
              <span className="truncate max-w-[220px]">• {scheme.tags}</span>
            )}
          </div>
        </div>

        {matchReasons && matchReasons.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {matchReasons.slice(0, 3).map((reason) => (
              <span
                key={reason}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-[11px] font-medium"
              >
                <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                  check_circle
                </span>
                {reason}
              </span>
            ))}
          </div>
        )}

        <p className="text-[13px] leading-relaxed text-slate-600 line-clamp-3 break-words">
          {scheme.details || "Open details to view full eligibility and benefits."}
        </p>
      </div>

      <footer className="pt-4 border-t border-slate-100 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-xs font-semibold text-emerald-700 line-clamp-2 max-w-full break-words sm:max-w-[55%]">
          {scheme.benefits
            ? scheme.benefits.slice(0, 90)
            : "Benefit details in record"}
        </span>
        <Link
          href={`/schemes/${encodeURIComponent(scheme.slug)}`}
          className="inline-flex w-full items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white hover:bg-gov-primary text-xs font-semibold transition-colors sm:w-auto sm:shrink-0"
        >
          <span>View Details</span>
          <span className="material-symbols-outlined text-[15px] transition-transform group-hover:translate-x-0.5" aria-hidden="true">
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
      {/* Executive Deep Navy Hero */}
      <section className="sevarth-hero-bg text-white overflow-hidden">
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-16 lg:pt-20 lg:pb-20 flex flex-col gap-10">
          <div className="max-w-3xl mx-auto text-center flex flex-col items-center gap-5">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-sky-100 text-xs font-semibold tracking-wide backdrop-blur-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-gov-teal" aria-hidden="true" />
              Unified Central &amp; State Welfare Portal
            </span>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[52px] font-bold text-white leading-[1.12] tracking-tight text-balance">
              {language === "hi"
                ? "एक मंच, सभी सरकारी योजनाएं और सहायता"
                : "Discover the government benefits built for you"}
            </h1>
            <p className="text-base sm:text-lg text-slate-300 text-pretty max-w-2xl leading-relaxed">
              {language === "hi"
                ? "योजना खोजें, पात्रता जांचें और सहायक AI से दस्तावेज़ों की सूची प्राप्त करें।"
                : "Search 3,400+ verified Central and State welfare schemes, check your eligibility in minutes, and get cited guidance from Sahayak AI."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
              <a
                href="#scheme-explorer"
                className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-white text-navy hover:bg-sky-50 shadow-lg shadow-black/20 transition-all font-semibold text-sm"
              >
                <span>Explore Schemes</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </a>
              <Link
                href="/check"
                className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-gov-primary text-white hover:bg-gov-blue border border-sky-400/30 transition-all font-semibold text-sm"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  fact_check
                </span>
                <span>Check Eligibility</span>
              </Link>
              <Link
                href="/sahayak"
                className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-white/10 text-white hover:bg-white/15 border border-white/20 backdrop-blur-xs transition-all font-semibold text-sm"
              >
                <span className="material-symbols-outlined text-[18px] text-gov-teal" aria-hidden="true">
                  auto_awesome
                </span>
                <span>Ask Sahayak AI</span>
              </Link>
            </div>
          </div>

          {/* Clean Stat Metrics Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-4xl mx-auto w-full pt-2">
            <div className="bg-white/[0.07] border border-white/12 backdrop-blur-xs rounded-2xl p-5 sm:p-6 text-center flex flex-col gap-1">
              <span className="font-display text-3xl md:text-4xl font-bold text-white tabular-nums tracking-tight">
                {meta ? meta.total.toLocaleString("en-IN") : "3,400+"}
              </span>
              <span className="text-xs font-medium text-sky-200/90 uppercase tracking-wider mt-0.5">
                Total Welfare Schemes
              </span>
            </div>
            <div className="bg-white/[0.07] border border-white/12 backdrop-blur-xs rounded-2xl p-5 sm:p-6 text-center flex flex-col gap-1">
              <span className="font-display text-3xl md:text-4xl font-bold text-white tabular-nums tracking-tight">
                {meta?.levels?.Central
                  ? meta.levels.Central.toLocaleString("en-IN")
                  : "541"}
              </span>
              <span className="text-xs font-medium text-sky-200/90 uppercase tracking-wider mt-0.5">
                Central Government
              </span>
            </div>
            <div className="bg-white/[0.07] border border-white/12 backdrop-blur-xs rounded-2xl p-5 sm:p-6 text-center flex flex-col gap-1">
              <span className="font-display text-3xl md:text-4xl font-bold text-white tabular-nums tracking-tight">
                {meta?.levels?.State
                  ? meta.levels.State.toLocaleString("en-IN")
                  : "2,859"}
              </span>
              <span className="text-xs font-medium text-sky-200/90 uppercase tracking-wider mt-0.5">
                States &amp; Union Territories
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Tabbed Browse by Categories / States / Tags */}
      <section aria-labelledby="browse-heading" className="bg-white border-b border-slate-200/80 py-14">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-gov-primary">
                Quick Discovery
              </span>
              <h2
                id="browse-heading"
                className="font-headline text-2xl md:text-3xl font-bold text-navy"
              >
                {activeBrowse === "categories"
                  ? "Browse schemes by category"
                  : activeBrowse === "states"
                    ? "Browse schemes by State / UT"
                    : "Browse by target group & tags"}
              </h2>
            </div>

            <div
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70 self-start md:self-auto"
              role="tablist"
              aria-label="Browse by"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeBrowse === "categories"}
                onClick={() => setActiveBrowse("categories")}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                  activeBrowse === "categories"
                    ? "bg-white text-navy shadow-xs"
                    : "text-slate-600 hover:text-navy"
                }`}
              >
                Categories
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeBrowse === "states"}
                onClick={() => setActiveBrowse("states")}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                  activeBrowse === "states"
                    ? "bg-white text-navy shadow-xs"
                    : "text-slate-600 hover:text-navy"
                }`}
              >
                States / UTs
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeBrowse === "tags"}
                onClick={() => setActiveBrowse("tags")}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                  activeBrowse === "tags"
                    ? "bg-white text-navy shadow-xs"
                    : "text-slate-600 hover:text-navy"
                }`}
              >
                Target Groups
              </button>
            </div>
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
                  className="group bg-slate-50/70 hover:bg-white border border-slate-200/80 hover:border-gov-primary/40 rounded-xl p-5 flex flex-col items-center text-center gap-3 hover:shadow-md transition-all duration-200 cursor-pointer"
                >
                  <span className="w-12 h-12 rounded-xl bg-gov-sky text-gov-primary group-hover:bg-gov-primary group-hover:text-white flex items-center justify-center transition-colors">
                    <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                      {CATEGORY_ICONS[idx % CATEGORY_ICONS.length]}
                    </span>
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-[13px] text-navy line-clamp-2 leading-snug">
                      {item.name}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {item.count.toLocaleString("en-IN")} schemes
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {activeBrowse === "states" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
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
                  className="p-4 rounded-xl bg-slate-50/70 hover:bg-white border border-slate-200/80 hover:border-gov-primary/40 hover:shadow-sm text-left flex items-center justify-between gap-2 transition-all cursor-pointer"
                >
                  <span className="font-semibold text-sm text-navy truncate">{st.name}</span>
                  <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-semibold text-gov-primary tabular-nums">
                    {st.count}
                  </span>
                </button>
              ))}
            </div>
          )}

          {activeBrowse === "tags" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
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
                  className="p-4 rounded-xl bg-slate-50/70 hover:bg-white border border-slate-200/80 hover:border-gov-primary/40 hover:shadow-sm text-left flex items-center justify-between gap-2 transition-all cursor-pointer"
                >
                  <span className="font-semibold text-sm text-navy truncate">{t.name}</span>
                  <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-semibold text-gov-primary tabular-nums">
                    {t.count}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Search, Fill & Filter Explorer */}
      <section
        id="scheme-explorer"
        aria-labelledby="explorer-heading"
        className="bg-gov-light py-14"
      >
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 flex flex-col gap-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2
                    id="explorer-heading"
                    className="font-headline text-xl sm:text-2xl font-bold text-navy"
                  >
                    Scheme Explorer
                  </h2>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Filter across Central &amp; State schemes by coverage, state, category, benefit type, or target group.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:text-navy hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    restart_alt
                  </span>
                  Reset filters
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="filter-query"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                      className="w-full h-10 pl-3.5 pr-10 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-navy placeholder:text-slate-400 text-sm"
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
                      className={`absolute right-2.5 top-2 p-0.5 rounded cursor-pointer ${
                        listening ? "text-light-error animate-pulse" : "text-slate-400 hover:text-gov-primary"
                      }`}
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        {listening ? "mic_off" : "mic"}
                      </span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="filter-level"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                    className="w-full h-10 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-navy text-sm"
                  >
                    <option value="">All Levels (Central &amp; State)</option>
                    <option value="Central">Central</option>
                    <option value="State">State / UT</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="filter-state"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                    className="w-full h-10 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-navy text-sm"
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
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                    className="w-full h-10 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-navy text-sm"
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
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                    className="w-full h-10 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-navy text-sm"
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
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                    className="w-full h-10 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-navy text-sm"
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
            </div>

            {/* Smart Suggest Accent Strip */}
            <div className="bg-gradient-to-r from-sky-50/90 to-teal-50/60 border-t border-sky-100 px-5 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                <div>
                  <label
                    htmlFor="suggest-occupation"
                    className="block text-xs font-semibold text-navy mb-1.5"
                  >
                    Occupation / Role (Smart Suggest)
                  </label>
                  <input
                    id="suggest-occupation"
                    type="text"
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    placeholder="e.g. Farmer, Student, Fisherman, Women"
                    className="w-full h-10 px-3.5 rounded-lg bg-white border border-sky-200/80 text-navy placeholder:text-slate-400 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="suggest-income"
                    className="block text-xs font-semibold text-navy mb-1.5"
                  >
                    Income Tier
                  </label>
                  <select
                    id="suggest-income"
                    value={income}
                    onChange={(e) => setIncome(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-white border border-sky-200/80 text-navy text-sm"
                  >
                    <option value="">Any Income</option>
                    <option value="low">Low Income / BPL / EWS</option>
                    <option value="2,00,000">Under ₹2 Lakh</option>
                    <option value="5,00,000">Under ₹5 Lakh</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void runSuggest()}
                  disabled={suggestBusy}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    auto_awesome
                  </span>
                  <span>{suggestBusy ? "Matching..." : "Suggest Matches"}</span>
                </button>
                {suggestMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setSuggestMode(false);
                      setSuggestResults(null);
                    }}
                    className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                  >
                    Back to All
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live Results Count */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-sm font-medium text-slate-600">
              {suggestMode
                ? `Showing top ${suggestResults?.length ?? 0} matching schemes`
                : busy
                  ? "Searching schemes..."
                  : `Showing ${results.items.length} of ${results.total.toLocaleString("en-IN")} matching schemes`}
            </p>
            <Link
              href="/profile#saved"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-navy hover:border-gov-primary hover:text-gov-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[16px] text-gov-primary" aria-hidden="true">
                bookmark
              </span>
              <span>Saved ({savedSchemes.length})</span>
            </Link>
          </div>

          {/* Error or Results Grid */}
          {error ? (
            <div className="bg-light-error-container border border-red-200 rounded-xl p-6 text-light-on-error-container">
              <strong className="block font-semibold">
                Could not load scheme records
              </strong>
              <p className="text-sm mt-1">
                {error}. Ensure the FastAPI backend is running on port 8000.
              </p>
            </div>
          ) : suggestMode ? (
            suggestResults && suggestResults.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
                {suggestResults.map((match) => (
                  <SchemeCard
                    key={match.scheme.slug}
                    scheme={match.scheme}
                    matchReasons={match.match_reasons}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                No strong matches found for those attributes. Try broadening your occupation or state filter.
              </div>
            )
          ) : busy && !results.items.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {Array.from({ length: 6 }, (_, i) => (
                <div
                  key={i}
                  className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : results.items.length > 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
                {results.items.map((scheme) => (
                  <SchemeCard key={scheme.slug} scheme={scheme} />
                ))}
              </div>

              {results.total > results.page_size && (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-6">
                  <button
                    type="button"
                    disabled={page <= 1 || busy}
                    onClick={() => setPage((p) => p - 1)}
                    className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-navy hover:border-gov-primary hover:text-gov-primary disabled:opacity-40 text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    ← Previous
                  </button>
                  <span className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm font-semibold text-navy tabular-nums">
                    Page {page} of {Math.ceil(results.total / results.page_size)}
                  </span>
                  <button
                    type="button"
                    disabled={
                      page >= Math.ceil(results.total / results.page_size) ||
                      busy
                    }
                    onClick={() => setPage((p) => p + 1)}
                    className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-navy hover:border-gov-primary hover:text-gov-primary disabled:opacity-40 text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    Next →
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center flex flex-col items-center gap-3">
              <p className="text-sm text-slate-600">
                No schemes matched your filters. Try resetting filters or asking Sahayak AI.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-lg bg-gov-primary text-white hover:bg-navy text-sm font-semibold cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>

      {/* How It Works */}
      <section aria-labelledby="how-heading" className="bg-white border-t border-slate-200/80 py-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-10">
          <div className="flex flex-col gap-1.5 text-center">
            <span className="text-xs font-bold uppercase tracking-wider text-gov-primary">
              Simple Process
            </span>
            <h2
              id="how-heading"
              className="font-headline text-2xl md:text-3xl font-bold text-navy"
            >
              Three steps to access your benefits
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6 flex flex-col items-start gap-3">
              <div className="flex items-center justify-between w-full">
                <span className="w-11 h-11 rounded-xl bg-gov-sky text-gov-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                    manage_search
                  </span>
                </span>
                <span className="font-display text-2xl font-bold text-slate-200">01</span>
              </div>
              <h3 className="font-headline font-bold text-base text-navy">Filter or Match</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Filter by state, category, and benefit type, or run Smart Suggest immediately in Guest Mode.
              </p>
            </div>

            <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6 flex flex-col items-start gap-3">
              <div className="flex items-center justify-between w-full">
                <span className="w-11 h-11 rounded-xl bg-gov-sky text-gov-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                    auto_awesome
                  </span>
                </span>
                <span className="font-display text-2xl font-bold text-slate-200">02</span>
              </div>
              <h3 className="font-headline font-bold text-base text-navy">Ask Sahayak RAG</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Receive verified, cited passages from scheme records along with a tailored document checklist.
              </p>
            </div>

            <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6 flex flex-col items-start gap-3">
              <div className="flex items-center justify-between w-full">
                <span className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                    task_alt
                  </span>
                </span>
                <span className="font-display text-2xl font-bold text-slate-200">03</span>
              </div>
              <h3 className="font-headline font-bold text-base text-navy">Save &amp; Track</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Track checklists locally as a guest, or sign in to sync your Document Vault securely across devices.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Accordion */}
      <section
        aria-labelledby="faq-heading"
        className="bg-gov-light border-t border-slate-200/80 py-14"
      >
        <div className="max-w-3xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
          <div className="flex flex-col gap-1.5 text-center">
            <span className="text-xs font-bold uppercase tracking-wider text-gov-primary">
              FAQ
            </span>
            <h2
              id="faq-heading"
              className="font-headline text-2xl md:text-3xl font-bold text-navy"
            >
              Frequently asked questions
            </h2>
          </div>

          <div className="flex flex-col gap-3">
            <details className="sevarth-faq bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
              <summary className="flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-navy cursor-pointer">
                <span>What can I do in Guest Mode without creating an account?</span>
                <span className="sevarth-faq-chevron material-symbols-outlined text-slate-400 transition-transform duration-200 shrink-0" aria-hidden="true">
                  expand_more
                </span>
              </summary>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                In Guest Mode you can search and filter all 3,400+ schemes, use the Smart Suggest matcher, ask the Sahayak RAG chatbot questions with source citations, and save schemes and document checklists in your browser.
              </p>
            </details>
            <details className="sevarth-faq bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
              <summary className="flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-navy cursor-pointer">
                <span>When do I need to sign in or create an account?</span>
                <span className="sevarth-faq-chevron material-symbols-outlined text-slate-400 transition-transform duration-200 shrink-0" aria-hidden="true">
                  expand_more
                </span>
              </summary>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                To add personal profile details and store your Document Vault securely in Supabase across sessions, create a free account or sign in from the Profile page or header.
              </p>
            </details>
          </div>
        </div>
      </section>
    </main>
  );
}
