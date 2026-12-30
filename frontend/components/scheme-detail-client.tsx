"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { askAssistant, fetchScheme, fetchSchemeGuide } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import {
  DOCUMENTS_KEY,
  EMPTY_DOCUMENTS,
  getChecklists,
  getSavedAiResponses,
  setChecklists,
  setSavedAiResponses,
  type SavedAiResponse,
  type SavedChecklist,
} from "../lib/storage";
import { useStoredValue } from "../lib/use-stored-value";
import { useVoice } from "../lib/use-voice";
import type { ChatCitation, Scheme, SchemeGuide } from "../lib/types";
import { syncWorkspaceValue } from "../lib/supabase-workspace";
import { FormattedMessage } from "./formatted-message";
import { SaveSchemeButton } from "./save-scheme-button";

type Message = {
  id: string;
  role: "assistant" | "citizen";
  question?: string;
  text: string;
  officialUrl?: string;
  citations?: ChatCitation[];
  checklistItems?: string[];
  saved?: boolean;
};

export function SchemeDetailClient() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const { showToast, isGuest, language } = useAuth();
  const {
    listening,
    speaking,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  } = useVoice();
  const vaultDocuments = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [scheme, setScheme] = useState<Scheme | null>(null);
  const [guide, setGuide] = useState<SchemeGuide | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<boolean[]>([]);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchScheme(slug)
      .then((value) => {
        if (!active) return;
        setScheme(value);
        const existingChecklist = getChecklists().find(
          (c) => c.schemeSlug === value.slug,
        );
        if (
          existingChecklist &&
          existingChecklist.items.length === value.documents_items.length
        ) {
          setChecked(existingChecklist.items.map((i) => i.checked));
        } else {
          setChecked(value.documents_items.map(() => false));
        }
        // Fetch official portal & structured steps in background
        fetchSchemeGuide(value.slug)
          .then((g) => {
            if (active) setGuide(g);
          })
          .catch(() => {});
      })
      .catch((reason: Error) => {
        if (active) setError(reason.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const vaultNamesLower = useMemo(
    () => vaultDocuments.map((d) => d.name.toLowerCase()),
    [vaultDocuments],
  );

  function isInVault(docLabel: string) {
    if (isGuest || !vaultNamesLower.length) return false;
    const lower = docLabel.toLowerCase();
    return vaultNamesLower.some(
      (v) => v.length >= 3 && (lower.includes(v) || v.includes(lower)),
    );
  }

  async function saveChecklist(customItems?: string[]) {
    if (!scheme) return;
    const labels = customItems ?? scheme.documents_items;
    if (!labels.length) return;

    const item: SavedChecklist = {
      schemeSlug: scheme.slug,
      schemeName: scheme.name,
      items: labels.map((label, index) => ({
        label,
        checked: customItems ? false : Boolean(checked[index] || isInVault(label)),
      })),
      updatedAt: new Date().toISOString(),
    };
    const current = getChecklists().filter(
      (entry) => entry.schemeSlug !== scheme.slug,
    );
    const next = [item, ...current];
    setChecklists(next);
    const res = await syncWorkspaceValue("checklists", next);
    showToast(
      res.synced
        ? "Checklist saved and synced to your account!"
        : "Checklist saved! Track it in your Profile.",
    );
  }

  async function saveAiReply(msg: Message) {
    if (!scheme) return;
    const entry: SavedAiResponse = {
      id: msg.id,
      question: msg.question || `Question on ${scheme.name}`,
      answer: msg.text,
      officialUrl: msg.officialUrl,
      schemeName: scheme.name,
      schemeSlug: scheme.slug,
      savedAt: new Date().toISOString(),
    };
    const existing = getSavedAiResponses().filter((r) => r.id !== msg.id);
    const next = [entry, ...existing];
    setSavedAiResponses(next);
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, saved: true } : m)),
    );
    await syncWorkspaceValue("savedResponses", next);
    showToast("AI response saved to your Profile!");
  }

  async function askQuestionText(raw: string) {
    const message = raw.trim();
    if (!message || sending) return;
    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: "citizen", text: message },
    ]);
    setSending(true);
    try {
      const response = await askAssistant(message, slug, language);
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          question: message,
          text: response.answer,
          officialUrl: response.official_url,
          citations: response.citations,
          checklistItems: response.checklist_items,
        },
      ]);
    } catch (reason) {
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text:
            reason instanceof Error
              ? `Could not reach Sahayak service: ${reason.message}`
              : "Could not reach Sahayak service.",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleRagSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim()) return;
    const q = question;
    setQuestion("");
    void askQuestionText(q);
  }

  if (loading) {
    return (
      <main className="flex-1 bg-gov-light py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-light-surface border border-gov-grey rounded p-8 text-center text-gov-text">
            Loading scheme details...
          </div>
        </div>
      </main>
    );
  }

  if (error || !scheme) {
    return (
      <main className="flex-1 bg-gov-light py-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-light-error-container border border-light-error rounded p-6 text-light-on-error-container flex flex-col gap-3">
            <strong className="text-lg">Scheme unavailable</strong>
            <p className="text-sm">
              {error || "This scheme could not be found."}
            </p>
            <Link href="/" className="text-sm font-semibold underline">
              ← Return to Browse Schemes
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const officialUrl = guide?.official_url || scheme.official_url || "";

  return (
    <main className="flex-1 bg-gov-light">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-6">
        {/* Breadcrumb */}
        <div className="flex flex-col items-start gap-2 no-print sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-gov-primary hover:underline"
          >
            <span className="material-symbols-outlined text-lg" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to Browse Schemes</span>
          </Link>
          <Link
            href="/profile#saved"
            className="text-sm font-semibold text-gov-primary hover:underline"
          >
            View Saved Schemes &amp; Checklists →
          </Link>
        </div>

        {/* Main 12-Col Layout: Scheme Details (7 cols) + Sahayak RAG Chatbot (5 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Scheme Details & Checklist (7 cols) */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            {/* Scheme Header Card */}
            <section className="sevarth-page-header p-5 sm:p-7 flex flex-col gap-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-1.5 flex-1 min-w-[220px]">
                  <span className="self-start px-2.5 py-1 rounded-md bg-gov-sky text-gov-primary text-[11px] font-semibold">
                    {scheme.categories.join(" • ")}
                  </span>
                  <h1 className="font-display text-2xl md:text-3xl font-bold text-navy mt-1 tracking-tight leading-snug">
                    {scheme.name}
                  </h1>
                  <p className="text-xs font-medium text-slate-500">
                    {scheme.level} Welfare Scheme {scheme.tags ? `• ${scheme.tags}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={() =>
                      speaking
                        ? stopSpeaking()
                        : speak(
                            `${scheme.name}. ${guide?.summary || scheme.details} Benefits: ${scheme.benefits}`,
                          )
                    }
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:border-gov-primary hover:text-gov-primary text-navy text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      {speaking ? "volume_off" : "volume_up"}
                    </span>
                    <span>{speaking ? "Stop" : "Listen"}</span>
                  </button>
                  <SaveSchemeButton slug={scheme.slug} className="h-10 px-4 text-xs" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200/70">
                <div className="bg-white rounded-xl p-4 border border-slate-200/80">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Key Benefits
                  </span>
                  <span className="text-sm font-semibold text-emerald-700 line-clamp-3 mt-1.5 block leading-snug">
                    {scheme.benefits || "See scheme overview below"}
                  </span>
                </div>
                <div className="bg-white rounded-xl p-4 border border-slate-200/80 flex flex-col justify-between">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Official Portal
                  </span>
                  {officialUrl ? (
                    <a
                      href={officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-gov-primary hover:underline mt-1.5 break-all"
                    >
                      <span>{officialUrl}</span>
                      <span className="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  ) : (
                    <span className="text-xs text-slate-500 mt-1.5">
                      Check MyScheme.gov.in or your nearest CSC
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Scheme Details */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
              <h2 className="font-headline text-xl font-semibold text-navy">
                Overview &amp; Benefits
              </h2>
              {guide?.summary && (
                <div className="p-3.5 rounded bg-gov-sky/25 border border-gov-sky text-sm text-navy font-medium">
                  {guide.summary}
                </div>
              )}
              {scheme.details && (
                <p className="text-sm text-gov-text whitespace-pre-line leading-relaxed">
                  {scheme.details}
                </p>
              )}
              {scheme.benefits && (
                <div className="pt-3 border-t border-gov-grey">
                  <h3 className="text-sm font-semibold text-navy mb-1">
                    Benefits
                  </h3>
                  <p className="text-sm text-gov-text whitespace-pre-line leading-relaxed">
                    {scheme.benefits}
                  </p>
                </div>
              )}
            </section>

            {/* Eligibility & Key Rules */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
              <h2 className="font-headline text-xl font-semibold text-navy">
                Eligibility Criteria
              </h2>
              {scheme.eligibility ? (
                <p className="text-sm text-gov-text whitespace-pre-line leading-relaxed">
                  {scheme.eligibility}
                </p>
              ) : (
                <p className="text-sm text-gov-text">
                  Ask Sahayak on the right or visit the official portal for detailed eligibility rules.
                </p>
              )}
            </section>

            {/* Interactive Document Checklist */}
            <section
              id="checklist"
              className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-headline text-xl font-semibold text-navy">
                    Required Documents Checklist
                  </h2>
                  <p className="text-xs text-gov-text mt-0.5">
                    Documents saved in your Vault are marked automatically. Save this checklist to track your readiness.
                  </p>
                </div>
                {scheme.documents_items.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => void saveChecklist()}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-sm font-semibold cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden="true">
                        playlist_add_check
                      </span>
                      <span>Save Checklist</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200/90 bg-white text-navy hover:bg-gov-light text-sm font-medium cursor-pointer"
                    >
                      Print
                    </button>
                  </div>
                )}
              </div>

              {scheme.documents_items.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {scheme.documents_items.map((item, index) => {
                    const inVault = isInVault(item);
                    const isChecked = Boolean(checked[index]) || inVault;
                    return (
                      <label
                        key={`${item}-${index}`}
                        className={`p-3 rounded border flex items-center justify-between gap-2 cursor-pointer sm:gap-3 sm:p-3.5 ${
                          isChecked
                            ? "border-light-secondary bg-light-secondary-container/40"
                            : "border-gov-grey bg-light-surface"
                        }`}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              const nextChecked = checked.map((v, i) =>
                                i === index ? !v : v,
                              );
                              setChecked(nextChecked);
                              // Auto-save if checklist already exists in profile
                              const existing = getChecklists();
                              if (existing.some((c) => c.schemeSlug === scheme.slug)) {
                                const updated = existing.map((c) =>
                                  c.schemeSlug !== scheme.slug
                                    ? c
                                    : {
                                        ...c,
                                        updatedAt: new Date().toISOString(),
                                        items: scheme.documents_items.map((lbl, idx) => ({
                                          label: lbl,
                                          checked: Boolean(nextChecked[idx] || isInVault(lbl)),
                                        })),
                                      },
                                );
                                setChecklists(updated);
                                void syncWorkspaceValue("checklists", updated);
                              }
                            }}
                            className="w-5 h-5 rounded border-input-border text-gov-primary focus:ring-gov-primary"
                          />
                          <span className="min-w-0 break-words text-sm font-medium text-navy">
                            {item}
                          </span>
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded text-xs font-medium shrink-0 ${
                            inVault
                              ? "bg-success-container text-on-success-container"
                              : isChecked
                                ? "bg-success-container text-on-success-container"
                                : "bg-gov-light border border-gov-grey text-gov-text"
                          }`}
                        >
                          {inVault ? "In Vault" : isChecked ? "Ready" : "Needed"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-gov-text">
                  No specific document list is provided. Ask Sahayak AI for guidance.
                </p>
              )}
            </section>

            {/* Step-by-step Application Guide */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="font-headline text-xl font-semibold text-navy">
                  How to Apply (Step-by-Step)
                </h2>
                {officialUrl && (
                  <a
                    href={officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-xs font-semibold"
                  >
                    <span>Apply on Official Website</span>
                    <span className="material-symbols-outlined text-sm" aria-hidden="true">
                      open_in_new
                    </span>
                  </a>
                )}
              </div>

              {guide?.steps && guide.steps.length > 0 ? (
                <ol className="flex flex-col gap-2.5 list-decimal list-inside text-sm text-gov-text">
                  {guide.steps.map((step, idx) => (
                    <li
                      key={idx}
                      className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-navy"
                    >
                      {step}
                    </li>
                  ))}
                </ol>
              ) : scheme.application ? (
                <p className="text-sm text-gov-text whitespace-pre-line leading-relaxed">
                  {scheme.application}
                </p>
              ) : (
                <p className="text-sm text-gov-text">
                  Visit your nearest Common Service Centre (CSC) or the official portal to apply.
                </p>
              )}
            </section>
          </div>

          {/* Right: Sahayak RAG Chatbot Panel (5 cols) */}
          <aside
            aria-label="Sahayak AI Assistant"
            className="lg:col-span-5 bg-light-surface border border-gov-grey rounded overflow-hidden flex flex-col lg:sticky lg:top-24"
          >
            <div className="bg-gov-sky text-on-gov-sky border-b border-gov-grey px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded bg-light-surface text-gov-blue flex items-center justify-center">
                  <span className="material-symbols-outlined text-xl" aria-hidden="true">
                    auto_awesome
                  </span>
                </span>
                <div>
                  <h2 className="font-headline text-lg font-semibold text-navy leading-tight">
                    Sahayak AI Assistant
                  </h2>
                  <p className="text-xs text-navy">
                    Ask anything about this scheme (Text or Voice)
                  </p>
                </div>
              </div>
            </div>

            {/* Chat Messages */}
            <div
              className="p-4 flex flex-col gap-4 h-[440px] overflow-y-auto overscroll-contain scroll-smooth bg-light-surface"
              aria-live="polite"
            >
              {messages.length === 0 && (
                <div className="bg-gov-light border border-gov-grey rounded p-4 text-sm text-gov-text">
                  <strong className="text-navy block mb-1">
                    Ask Sahayak about {scheme.name}
                  </strong>
                  Ask about required documents, eligibility rules, benefits, or application steps—by typing or speaking.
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
                    <div className="max-w-[85%] bg-gov-primary text-on-gov-primary rounded px-4 py-2.5 text-sm">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
                      <FormattedMessage text={msg.text} />
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gov-grey">
                        <button
                          type="button"
                          onClick={() => (speaking ? stopSpeaking() : speak(msg.text))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:border-gov-primary text-xs font-medium text-navy cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            {speaking ? "volume_off" : "volume_up"}
                          </span>
                          <span>{speaking ? "Stop" : "Listen"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={msg.saved}
                          onClick={() => void saveAiReply(msg)}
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
                        {msg.checklistItems && msg.checklistItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void saveChecklist(msg.checklistItems)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-gov-primary text-on-gov-primary text-xs font-semibold cursor-pointer"
                          >
                            <span>Save Checklist</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="text-xs text-gov-text italic">
                  Sahayak is thinking...
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Prompts + Input */}
            <div className="p-4 bg-gov-light border-t border-gov-grey flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void askQuestionText("What documents are required?")}
                  className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy hover:border-gov-primary text-xs font-medium cursor-pointer"
                >
                  Required documents?
                </button>
                <button
                  type="button"
                  onClick={() => void askQuestionText("Who is eligible for this scheme?")}
                  className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy hover:border-gov-primary text-xs font-medium cursor-pointer"
                >
                  Who is eligible?
                </button>
                <button
                  type="button"
                  onClick={() => void askQuestionText("How do I apply step by step?")}
                  className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy hover:border-gov-primary text-xs font-medium cursor-pointer"
                >
                  How to apply?
                </button>
              </div>

              <form onSubmit={handleRagSubmit} className="flex items-center gap-2">
                <label htmlFor="rag-input" className="sr-only">
                  Ask Sahayak a question
                </label>
                <input
                  id="rag-input"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask or tap mic to speak..."
                  className="min-w-0 flex-1 h-11 px-3 rounded-lg bg-slate-50/70 focus:bg-white border border-slate-200 text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                />
                <button
                  type="button"
                  onClick={() =>
                    listening
                      ? stopListening()
                      : startListening((text) => {
                          setQuestion(text);
                          void askQuestionText(text);
                        })
                  }
                  aria-label={listening ? "Stop voice input" : "Speak question"}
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
                  aria-label="Send question"
                  className="w-11 h-11 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors disabled:opacity-50 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-xl" aria-hidden="true">
                    send
                  </span>
                </button>
              </form>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
