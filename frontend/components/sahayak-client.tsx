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
    <main className="flex-1 bg-gov-light py-6 sm:py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
        <div className="bg-gov-sky text-on-gov-sky border border-gov-grey rounded p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-2xl text-navy" aria-hidden="true">
                auto_awesome
              </span>
              <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-semibold text-navy">
                Sahayak AI Assistant
              </h1>
            </div>
            <p className="text-sm text-navy max-w-2xl">
              Ask about any Central or State welfare scheme—including the latest 2025–2026 initiatives—by typing or speaking. Save answers and checklists directly to your space.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded bg-light-surface border border-gov-grey text-xs font-semibold text-navy cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={autoSpeak}
              onChange={(e) => setAutoSpeak(e.target.checked)}
              className="rounded border-input-border text-gov-primary"
            />
            <span>Auto-read replies</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Clean Gemini-style Sahayak RAG Chat (7 cols) */}
          <section
            aria-label="Sahayak AI Chat"
            className="lg:col-span-7 bg-light-surface border border-gov-grey rounded overflow-hidden flex flex-col"
          >
            <div className="bg-navy text-on-navy px-5 py-3.5 flex items-center justify-between">
              <span className="font-semibold text-sm flex items-center gap-2">
                <span className="material-symbols-outlined text-gov-teal text-lg" aria-hidden="true">
                  forum
                </span>
                Ask Sahayak (Text &amp; Voice)
              </span>
              {speaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="text-xs px-2.5 py-1 rounded bg-gov-primary text-on-gov-primary hover:bg-gov-blue cursor-pointer"
                >
                  Stop Speaking
                </button>
              )}
            </div>

            <div
              className="p-3 sm:p-5 flex flex-col gap-4 h-[52svh] min-h-[280px] max-h-[600px] overflow-y-auto overscroll-contain scroll-smooth sm:h-[58vh] sm:min-h-[380px]"
              aria-live="polite"
            >
              {messages.length === 0 && (
                <div className="bg-gov-light border border-gov-grey rounded p-5 text-sm text-gov-text flex flex-col gap-2">
                  <strong className="text-navy">How can Sahayak help you today?</strong>
                  <p>
                    Ask about scheme eligibility, benefits, required documents, official portals, or latest 2025–2026 welfare schemes. Use the microphone button to speak your question.
                  </p>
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
                    <div className="max-w-[85%] break-words bg-gov-primary text-on-gov-primary rounded px-4 py-2.5 text-sm">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="bg-light-surface border border-gov-grey rounded p-4 flex flex-col gap-3 shadow-xs">
                      <div className="flex items-center gap-2 text-xs font-semibold text-navy">
                        <span className="w-6 h-6 rounded bg-gov-sky text-navy flex items-center justify-center">
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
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
                          className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-gov-light border border-gov-primary text-gov-primary hover:bg-gov-sky/30 text-xs font-semibold"
                        >
                          <span>Visit Official Portal</span>
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            open_in_new
                          </span>
                        </a>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gov-grey">
                        <button
                          type="button"
                          onClick={() => (speaking ? stopSpeaking() : speak(msg.text))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-gov-grey bg-gov-light hover:border-gov-primary text-xs font-medium text-navy cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            {speaking ? "volume_off" : "volume_up"}
                          </span>
                          <span>{speaking ? "Stop" : "Listen"}</span>
                        </button>

                        <button
                          type="button"
                          disabled={msg.saved}
                          onClick={() => void handleSaveResponse(msg)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium cursor-pointer ${
                            msg.saved
                              ? "bg-success-container text-on-success-container border-light-secondary"
                              : "bg-light-surface text-gov-primary border-gov-primary hover:bg-gov-light"
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            {msg.saved ? "bookmark_added" : "bookmark_add"}
                          </span>
                          <span>{msg.saved ? "Saved" : "Save Response"}</span>
                        </button>
                      </div>

                      {msg.citations && msg.citations.length > 0 && (
                        <details className="text-xs text-gov-text">
                          <summary className="cursor-pointer font-medium text-gov-primary">
                            View related schemes ({msg.citations.length})
                          </summary>
                          <div className="mt-2 flex flex-col gap-2">
                            {msg.citations.map((cit, cIdx) => {
                              const isFallback =
                                cit.source_type === "up_to_date_fallback";
                              return (
                                <div
                                  key={`${cit.scheme_slug}-${cIdx}`}
                                  className="bg-gov-light border border-gov-grey rounded p-2.5 flex flex-col gap-1"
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
                                    <span className="px-2 py-0.5 rounded bg-light-surface border border-gov-grey text-[11px] text-navy">
                                      {isFallback ? "Latest Update" : cit.field}
                                    </span>
                                  </div>
                                  <p className="text-gov-text line-clamp-3">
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
                <div className="flex items-center gap-2 text-xs text-gov-text">
                  <span className="w-2 h-2 rounded-full bg-gov-primary animate-ping" />
                  <span>Sahayak is thinking...</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-4 bg-gov-light border-t border-gov-grey flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  "PM Surya Ghar Muft Bijli Yojana",
                  "Scholarship for college students",
                  "Majhi Ladki Bahin eligibility & documents",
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
              <form onSubmit={handleSubmit} className="flex flex-wrap gap-2 sm:flex-nowrap">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask anything about government schemes..."
                  className="min-w-0 flex-1 basis-[150px] h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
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
                  className={`w-11 h-11 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                    listening
                      ? "bg-light-error-container border-light-error text-light-error animate-pulse"
                      : "bg-light-surface border-input-border text-gov-primary hover:bg-gov-light"
                  }`}
                >
                  <span className="material-symbols-outlined text-xl" aria-hidden="true">
                    {listening ? "mic_off" : "mic"}
                  </span>
                </button>
                <button
                  type="submit"
                  disabled={sending || !question.trim()}
                  className="shrink-0 px-4 sm:px-5 h-11 rounded bg-gov-primary text-on-gov-primary hover:bg-navy disabled:opacity-50 text-sm font-semibold cursor-pointer"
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
                Enter your basic details to discover schemes tailored to you.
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
                  Income Tier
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
                          className="min-w-0 flex-1 break-words text-sm font-semibold text-navy hover:text-gov-primary hover:underline"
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
