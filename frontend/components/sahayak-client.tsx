"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { askAssistant, suggestSchemes } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import {
  getSavedAiResponses,
  setSavedAiResponses,
  type SavedAiResponse,
} from "../lib/storage";
import { syncWorkspaceValue } from "../lib/supabase-workspace";
import { useVoice } from "../lib/use-voice";
import type { ChatCitation, SuggestMatch } from "../lib/types";
import { FormattedMessage } from "./formatted-message";
import { SaveSchemeButton } from "./save-scheme-button";

type Message = {
  id: string;
  role: "assistant" | "citizen";
  question?: string;
  text: string;
  officialUrl?: string;
  checklistItems?: string[];
  citations?: ChatCitation[];
  saved?: boolean;
};

export function SahayakClient() {
  const { showToast, language } = useAuth();
  const {
    listening,
    speaking,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  } = useVoice();

  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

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
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "citizen", text },
    ]);
    setSending(true);
    try {
      const res = await askAssistant(text, undefined, language);
      const reply: Message = {
        id: crypto.randomUUID(),
        role: "assistant",
        question: text,
        text: res.answer,
        officialUrl: res.official_url,
        checklistItems: res.checklist_items,
        citations: res.citations,
      };
      setMessages((prev) => [...prev, reply]);
      if (autoSpeak) speak(res.answer);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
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

  async function handleSaveResponse(msg: Message) {
    const entry: SavedAiResponse = {
      id: msg.id,
      question: msg.question || "Sahayak AI Guidance",
      answer: msg.text,
      officialUrl: msg.officialUrl,
      savedAt: new Date().toISOString(),
    };
    const existing = getSavedAiResponses().filter((r) => r.id !== msg.id);
    const next = [entry, ...existing];
    setSavedAiResponses(next);
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, saved: true } : m)),
    );
    const res = await syncWorkspaceValue("savedResponses", next);
    showToast(
      res.synced
        ? "Response saved to your account!"
        : "Response saved! View it anytime in your Profile.",
    );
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
    <main className="flex-1 bg-gov-light py-6 sm:py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
        <div className="sevarth-page-header p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-navy to-gov-primary text-white flex items-center justify-center shrink-0 shadow-xs">
              <span className="material-symbols-outlined text-[22px] text-gov-teal" aria-hidden="true">
                auto_awesome
              </span>
            </span>
            <div className="flex flex-col gap-1">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-navy tracking-tight">
                Sahayak AI Assistant
              </h1>
              <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
                Ask about any Central or State welfare scheme—including the latest 2025–2026 initiatives—by typing or speaking. Save answers and checklists directly to your profile.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-navy cursor-pointer shrink-0 shadow-xs hover:border-gov-primary/50 transition-colors">
            <input
              type="checkbox"
              checked={autoSpeak}
              onChange={(e) => setAutoSpeak(e.target.checked)}
              className="rounded border-slate-300 text-gov-primary accent-gov-primary"
            />
            <span>Auto-read replies</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Clean Sahayak RAG Chat (7 cols) */}
          <section
            aria-label="Sahayak AI Chat"
            className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden flex flex-col"
          >
            <div className="bg-white border-b border-slate-100 px-5 py-3.5 flex items-center justify-between">
              <span className="font-semibold text-sm text-navy flex items-center gap-2.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                <span>Sahayak RAG</span>
                <span className="text-xs font-normal text-slate-400">Text &amp; Voice</span>
              </span>
              {speaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    volume_off
                  </span>
                  Stop Speaking
                </button>
              )}
            </div>

            <div
              className="p-4 sm:p-6 flex flex-col gap-4 h-[52svh] min-h-[300px] max-h-[600px] overflow-y-auto overscroll-contain scroll-smooth sm:h-[58vh] sm:min-h-[400px] bg-slate-50/40"
              aria-live="polite"
            >
              {messages.length === 0 && (
                <div className="my-auto max-w-md mx-auto text-center flex flex-col items-center gap-3 py-6">
                  <span className="w-12 h-12 rounded-2xl bg-gov-sky text-gov-primary flex items-center justify-center">
                    <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                      forum
                    </span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <strong className="font-headline text-base font-bold text-navy">
                      How can Sahayak help you today?
                    </strong>
                    <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                      Ask about eligibility, benefits, required documents, official portals, or latest welfare schemes using text or voice.
                    </p>
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === "citizen"
                      ? "flex justify-end"
                      : "flex flex-col gap-2"
                  }
                >
                  {msg.role === "citizen" ? (
                    <div className="max-w-[85%] break-words bg-navy text-white rounded-2xl rounded-br-sm px-4 py-2.5 text-sm shadow-xs leading-relaxed">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-sm p-4 sm:p-5 flex flex-col gap-3 shadow-[0_1px_3px_rgba(10,37,64,0.04)]">
                      <div className="flex items-center gap-2 text-xs font-bold text-navy">
                        <span className="w-6 h-6 rounded-lg bg-gov-sky text-gov-primary flex items-center justify-center">
                          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                            auto_awesome
                          </span>
                        </span>
                        <span>Sahayak</span>
                      </div>
                      <FormattedMessage text={msg.text} />

                      {msg.officialUrl && (
                        <a
                          href={msg.officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gov-sky text-gov-primary border border-sky-200/80 hover:bg-sky-100 text-xs font-semibold transition-colors"
                        >
                          <span>Visit Official Portal</span>
                          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                            open_in_new
                          </span>
                        </a>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => (speaking ? stopSpeaking() : speak(msg.text))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:border-gov-primary hover:bg-white text-xs font-medium text-navy transition-colors cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            {speaking ? "volume_off" : "volume_up"}
                          </span>
                          <span>{speaking ? "Stop" : "Listen"}</span>
                        </button>

                        <button
                          type="button"
                          disabled={msg.saved}
                          onClick={() => void handleSaveResponse(msg)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            msg.saved
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-white text-gov-primary border-slate-200 hover:border-gov-primary hover:bg-gov-sky/40"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            {msg.saved ? "bookmark_added" : "bookmark_add"}
                          </span>
                          <span>{msg.saved ? "Saved" : "Save Response"}</span>
                        </button>
                      </div>

                      {msg.citations && msg.citations.length > 0 && (
                        <details className="text-xs text-slate-600">
                          <summary className="cursor-pointer font-semibold text-gov-primary hover:underline">
                            View related schemes ({msg.citations.length})
                          </summary>
                          <div className="mt-2.5 flex flex-col gap-2">
                            {msg.citations.map((cit, cIdx) => {
                              const isFallback =
                                cit.source_type === "up_to_date_fallback";
                              return (
                                <div
                                  key={`${cit.scheme_slug}-${cIdx}`}
                                  className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 flex flex-col gap-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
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
                                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-semibold text-slate-600">
                                      {isFallback ? "Latest Update" : cit.field}
                                    </span>
                                  </div>
                                  <p className="text-slate-600 line-clamp-3 leading-relaxed">
                                    {cit.excerpt}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2.5 text-xs font-medium text-slate-500 bg-white border border-slate-200 rounded-xl px-4 py-3 self-start shadow-xs">
                  <span className="w-2 h-2 rounded-full bg-gov-primary animate-pulse" />
                  <span>Sahayak is searching scheme records...</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-4 sm:p-5 bg-white border-t border-slate-100 flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  "PM Surya Ghar Muft Bijli Yojana",
                  "Scholarship for college students",
                  "Majhi Ladki Bahin eligibility & documents",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void askGlobal(prompt)}
                    className="px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200 text-slate-700 hover:border-gov-primary hover:text-gov-primary hover:bg-gov-sky/40 text-xs font-medium transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSubmit} className="flex flex-wrap gap-2 sm:flex-nowrap">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask anything about government schemes..."
                  className="min-w-0 flex-1 basis-[150px] h-11 px-4 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-navy placeholder:text-slate-400 text-sm"
                />
                <button
                  type="button"
                  onClick={() =>
                    listening
                      ? stopListening()
                      : startListening((text) => {
                          setQuestion(text);
                          void askGlobal(text);
                        })
                  }
                  aria-label={listening ? "Stop voice input" : "Speak question"}
                  title={listening ? "Listening..." : "Speak your question"}
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    listening
                      ? "bg-red-50 border-red-300 text-red-600 animate-pulse"
                      : "bg-white border-slate-200 text-slate-600 hover:border-gov-primary hover:text-gov-primary"
                  }`}
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    {listening ? "mic_off" : "mic"}
                  </span>
                </button>
                <button
                  type="submit"
                  disabled={sending || !question.trim()}
                  className="shrink-0 inline-flex items-center gap-1.5 px-5 h-11 rounded-xl bg-navy text-white hover:bg-gov-primary disabled:opacity-40 text-sm font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <span>Ask</span>
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    send
                  </span>
                </button>
              </form>
            </div>
          </section>

          {/* Right: Quick Eligibility & Scheme Suggester (5 cols) */}
          <section
            aria-label="Check Scheme Matches"
            className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl shadow-xs p-5 sm:p-6 flex flex-col gap-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h2 className="font-headline text-lg font-bold text-navy">
                Find Matching Schemes
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter your basic details to surface schemes tailored to your profile.
              </p>
            </div>

            <form onSubmit={handleSuggest} className="flex flex-col gap-3.5">
              <div>
                <label htmlFor="s-state" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  State / UT
                </label>
                <input
                  id="s-state"
                  type="text"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="e.g. Maharashtra, Karnataka, Rajasthan"
                  className="w-full h-10 px-3.5 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-sm text-navy placeholder:text-slate-400"
                />
              </div>
              <div>
                <label htmlFor="s-occ" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Occupation / Target Group
                </label>
                <input
                  id="s-occ"
                  type="text"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder="e.g. Farmer, Student, Construction Worker"
                  className="w-full h-10 px-3.5 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-sm text-navy placeholder:text-slate-400"
                />
              </div>
              <div>
                <label htmlFor="s-cat" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Category
                </label>
                <input
                  id="s-cat"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Education, Agriculture, Health, Women"
                  className="w-full h-10 px-3.5 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-sm text-navy placeholder:text-slate-400"
                />
              </div>
              <div>
                <label htmlFor="s-inc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Income Tier
                </label>
                <select
                  id="s-inc"
                  value={income}
                  onChange={(e) => setIncome(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-sm text-navy"
                >
                  <option value="">Any</option>
                  <option value="low">Low Income / BPL / EWS</option>
                  <option value="2,00,000">Under ₹2 Lakh</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={suggestBusy}
                className="mt-1 h-11 rounded-xl bg-gov-primary text-white hover:bg-navy text-sm font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {suggestBusy ? "Finding matches..." : "Check Matching Schemes"}
              </button>
            </form>

            {matches !== null && (
              <div className="pt-4 border-t border-slate-100 flex flex-col gap-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Top {matches.length} Matches
                </h3>
                {matches.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No matches found. Try entering broader keywords.
                  </p>
                ) : (
                  matches.map((m) => (
                    <div
                      key={m.scheme.slug}
                      className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/70 hover:bg-white hover:border-gov-primary/40 transition-colors flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/schemes/${encodeURIComponent(m.scheme.slug)}`}
                          className="min-w-0 flex-1 break-words text-sm font-semibold text-navy hover:text-gov-primary hover:underline"
                        >
                          {m.scheme.name}
                        </Link>
                        <SaveSchemeButton slug={m.scheme.slug} />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {m.match_reasons.map((r) => (
                          <span
                            key={r}
                            className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-[11px] font-medium"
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
