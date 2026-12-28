"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { askAssistant, suggestSchemes } from "../lib/api";
import type { ChatCitation, SuggestMatch } from "../lib/types";
import { SaveSchemeButton } from "./save-scheme-button";
import { VoiceInputButton, VoiceResponseButton } from "./voice-controls";

type Message = {
  role: "assistant" | "citizen";
  text: string;
  citations?: ChatCitation[];
};

export function SahayakClient() {
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);

  // Eligibility / Scheme Suggester state
  const [state, setState] = useState("");
  const [occupation, setOccupation] = useState("");
  const [category, setCategory] = useState("");
  const [income, setIncome] = useState("");
  const [matches, setMatches] = useState<SuggestMatch[] | null>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);

  async function askGlobal(raw: string) {
    const text = raw.trim();
    if (!text || sending) return;
    setMessages((prev) => [...prev, { role: "citizen", text }]);
    setSending(true);
    try {
      const res = await askAssistant(text);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: res.answer, citations: res.citations },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text:
            err instanceof Error
              ? `Could not reach Sahayak service: ${err.message}`
              : "Could not reach Sahayak service.",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!question.trim()) return;
    const q = question;
    setQuestion("");
    void askGlobal(q);
  }

  async function handleSuggest(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSuggestBusy(true);
    try {
      const res = await suggestSchemes({
        state,
        occupation,
        category,
        income,
        limit: 6,
      });
      setMatches(res.items);
    } finally {
      setSuggestBusy(false);
    }
  }

  return (
    <main className="flex-1 bg-gov-light py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
        <div className="bg-gov-sky text-on-gov-sky border border-gov-grey rounded p-6 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-navy" aria-hidden="true">
              auto_awesome
            </span>
            <h1 className="font-display text-2xl md:text-3xl font-semibold text-navy">
              Sahayak RAG Assistant &amp; Eligibility Matcher
            </h1>
          </div>
          <p className="text-sm text-navy max-w-3xl">
            Ask questions across all 3,400+ schemes in dataset.csv or enter your basic details to find matching schemes—available immediately in Guest Mode.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Global Sahayak RAG Chat (7 cols) */}
          <section
            aria-label="Global Sahayak RAG Chat"
            className="lg:col-span-7 bg-light-surface border border-gov-grey rounded overflow-hidden flex flex-col"
          >
            <div className="bg-navy text-on-navy px-5 py-3.5 flex items-center justify-between">
              <span className="font-semibold text-sm">
                Ask Across All Schemes (dataset.csv RAG)
              </span>
              <span className="text-xs text-gov-sky">Source-grounded</span>
            </div>

            <div
              className="p-4 flex flex-col gap-4 min-h-[340px] max-h-[500px] overflow-y-auto"
              aria-live="polite"
            >
              {messages.length === 0 && (
                <div className="bg-gov-light border border-gov-grey rounded p-4 text-sm text-gov-text">
                  Try asking about scholarships, farmer assistance, MSME loans, women empowerment, or construction worker benefits.
                </div>
              )}

              {messages.map((msg, idx) => (
                <div
                  key={`${msg.role}-${idx}`}
                  className={
                    msg.role === "citizen"
                      ? "flex justify-end"
                      : "flex flex-col gap-2"
                  }
                >
                  {msg.role === "citizen" ? (
                    <div className="max-w-[85%] bg-gov-light border border-gov-grey text-navy rounded px-4 py-2.5 text-sm">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="bg-light-surface border border-gov-grey rounded p-4 flex flex-col gap-3">
                      <p className="text-sm text-gov-text">{msg.text}</p>
                      <VoiceResponseButton
                        text={[
                          msg.text,
                          ...(msg.citations ?? []).map((citation) => citation.excerpt),
                        ].join(". ")}
                      />
                      {msg.citations?.map((cit, cIdx) => {
                        const isFallback = cit.source_type === "up_to_date_fallback";
                        return (
                          <div
                            key={`${cit.scheme_slug}-${cIdx}`}
                            className="bg-gov-light border border-gov-grey rounded p-3 text-xs flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              {isFallback ? (
                                <span className="font-semibold text-navy">
                                  {cit.scheme_name}
                                </span>
                              ) : (
                                <Link
                                  href={`/schemes/${encodeURIComponent(cit.scheme_slug)}`}
                                  className="font-semibold text-gov-primary hover:underline"
                                >
                                  {cit.scheme_name} →
                                </Link>
                              )}
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded font-medium ${
                                    isFallback
                                      ? "bg-warning-container text-on-warning-container"
                                      : "bg-light-surface border border-gov-grey text-navy"
                                  }`}
                                >
                                  {isFallback ? "Up-to-date Fallback" : cit.field}
                                </span>
                              </div>
                            </div>
                            <p className="text-gov-text whitespace-pre-line">
                              {cit.excerpt}
                            </p>
                            <span className="text-[11px] text-gov-text/80">
                              Source: {cit.source}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <p className="text-xs text-gov-text italic">
                  Searching 3,400+ schemes...
                </p>
              )}
            </div>

            <div className="p-4 bg-gov-light border-t border-gov-grey flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  "Scholarship for backward class students",
                  "Financial assistance for fishermen",
                  "Loan for women entrepreneurs",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void askGlobal(prompt)}
                    className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy hover:border-gov-primary text-xs font-medium cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask Sahayak about any welfare scheme..."
                  className="min-w-[180px] flex-1 h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                />
                <VoiceInputButton onTranscript={setQuestion} />
                <button
                  type="submit"
                  disabled={sending || !question.trim()}
                  className="px-5 h-11 rounded bg-gov-primary text-on-gov-primary hover:bg-navy disabled:opacity-50 text-sm font-semibold cursor-pointer"
                >
                  Ask
                </button>
              </form>
            </div>
          </section>

          {/* Right: Quick Eligibility & Scheme Suggester (5 cols) */}
          <section
            aria-label="Check Scheme Matches"
            className="lg:col-span-5 bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4"
          >
            <div>
              <h2 className="font-headline text-xl font-semibold text-navy">
                Find Matching Schemes
              </h2>
              <p className="text-xs text-gov-text mt-0.5">
                Fill any fields below to get ranked suggestions from dataset.csv.
              </p>
            </div>

            <form onSubmit={handleSuggest} className="flex flex-col gap-3">
              <div>
                <label htmlFor="s-state" className="block text-xs font-semibold text-navy mb-1">
                  State / UT
                </label>
                <input
                  id="s-state"
                  type="text"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="e.g. Maharashtra, Karnataka, Rajasthan"
                  className="w-full h-10 px-3 rounded border border-input-border text-sm"
                />
              </div>
              <div>
                <label htmlFor="s-occ" className="block text-xs font-semibold text-navy mb-1">
                  Occupation / Target Group
                </label>
                <input
                  id="s-occ"
                  type="text"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder="e.g. Farmer, Student, Construction Worker"
                  className="w-full h-10 px-3 rounded border border-input-border text-sm"
                />
              </div>
              <div>
                <label htmlFor="s-cat" className="block text-xs font-semibold text-navy mb-1">
                  Category
                </label>
                <input
                  id="s-cat"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Education, Agriculture, Health, Women"
                  className="w-full h-10 px-3 rounded border border-input-border text-sm"
                />
              </div>
              <div>
                <label htmlFor="s-inc" className="block text-xs font-semibold text-navy mb-1">
                  Income Keyword
                </label>
                <select
                  id="s-inc"
                  value={income}
                  onChange={(e) => setIncome(e.target.value)}
                  className="w-full h-10 px-3 rounded border border-input-border text-sm bg-light-surface"
                >
                  <option value="">Any</option>
                  <option value="low">Low Income / BPL / EWS</option>
                  <option value="2,00,000">Under ₹2 Lakh</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={suggestBusy}
                className="h-11 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {suggestBusy ? "Finding matches..." : "Check Matching Schemes"}
              </button>
            </form>

            {matches !== null && (
              <div className="pt-4 border-t border-gov-grey flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-navy">
                  Top {matches.length} Matches
                </h3>
                {matches.length === 0 ? (
                  <p className="text-xs text-gov-text">
                    No matches found. Try entering broader keywords.
                  </p>
                ) : (
                  matches.map((m) => (
                    <div
                      key={m.scheme.slug}
                      className="p-3 rounded border border-gov-grey bg-gov-light flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/schemes/${encodeURIComponent(m.scheme.slug)}`}
                          className="text-sm font-semibold text-navy hover:text-gov-primary hover:underline"
                        >
                          {m.scheme.name}
                        </Link>
                        <SaveSchemeButton slug={m.scheme.slug} />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {m.match_reasons.map((r) => (
                          <span
                            key={r}
                            className="px-2 py-0.5 rounded bg-success-container text-on-success-container text-xs"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
