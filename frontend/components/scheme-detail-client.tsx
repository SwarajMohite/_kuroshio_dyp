"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { askAssistant, fetchScheme } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import {
  DOCUMENTS_KEY,
  EMPTY_DOCUMENTS,
  getChecklists,
  setChecklists,
  type SavedChecklist,
} from "../lib/storage";
import { useStoredValue } from "../lib/use-stored-value";
import type { ChatCitation, Scheme } from "../lib/types";
import { syncWorkspaceValue } from "../lib/supabase-workspace";
import { SaveSchemeButton } from "./save-scheme-button";
import { VoiceInputButton, VoiceResponseButton } from "./voice-controls";

type Message = {
  role: "assistant" | "citizen";
  text: string;
  citations?: ChatCitation[];
  checklistItems?: string[];
};

export function SchemeDetailClient() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const { showToast, isGuest } = useAuth();
  const vaultDocuments = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);

  const [scheme, setScheme] = useState<Scheme | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<boolean[]>([]);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);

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
        checked: customItems ? false : Boolean(checked[index]),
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
        ? "Checklist saved and synced to your Supabase profile!"
        : "Checklist saved to your browser (Guest Mode)!",
    );
  }

  async function persistChecklistProgress(nextChecked: boolean[]) {
    if (!scheme || !scheme.documents_items.length) return;
    const item: SavedChecklist = {
      schemeSlug: scheme.slug,
      schemeName: scheme.name,
      items: scheme.documents_items.map((label, index) => ({
        label,
        checked: Boolean(nextChecked[index]),
      })),
      updatedAt: new Date().toISOString(),
    };
    const current = getChecklists().filter(
      (entry) => entry.schemeSlug !== scheme.slug,
    );
    const next = [item, ...current];
    setChecklists(next);
    await syncWorkspaceValue("checklists", next);
  }

  async function askQuestionText(raw: string) {
    const message = raw.trim();
    if (!message || sending) return;
    setMessages((current) => [...current, { role: "citizen", text: message }]);
    setSending(true);
    try {
      const response = await askAssistant(message, slug);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: response.answer,
          citations: response.citations,
          checklistItems: response.checklist_items,
        },
      ]);
    } catch (reason) {
      setMessages((current) => [
        ...current,
        {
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
              {error || "This scheme was not found in the supplied dataset."}
            </p>
            <Link href="/" className="text-sm font-semibold underline">
              ← Return to Browse Schemes
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 bg-gov-light">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-6">
        {/* Breadcrumb */}
        <div className="flex items-center justify-between gap-4 no-print">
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
            <section className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
                  <span className="self-start px-2.5 py-1 rounded bg-gov-light border border-gov-grey text-navy text-xs font-medium">
                    {scheme.categories.join(" • ")}
                  </span>
                  <h1 className="font-display text-2xl md:text-3xl font-semibold text-navy mt-1">
                    {scheme.name}
                  </h1>
                  <p className="text-sm text-gov-text">
                    {scheme.level} Level • {scheme.tags || "Dataset record"}
                  </p>
                </div>
                <SaveSchemeButton slug={scheme.slug} className="min-h-[40px] px-4 py-2 text-sm" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-gov-grey">
                <div className="bg-gov-light rounded p-4 border border-gov-grey">
                  <span className="block text-xs font-medium text-gov-text">
                    Benefits Summary
                  </span>
                  <span className="text-sm font-semibold text-on-success-container line-clamp-3 mt-1 block">
                    {scheme.benefits || "See scheme details below"}
                  </span>
                </div>
                <div className="bg-gov-light rounded p-4 border border-gov-grey">
                  <span className="block text-xs font-medium text-gov-text">
                    Record Source
                  </span>
                  <span className="font-mono text-sm font-semibold text-navy mt-1 block">
                    dataset.csv ({scheme.slug})
                  </span>
                </div>
              </div>

              <div className="p-3 rounded bg-warning-container text-on-warning-container text-xs">
                <strong>Guidance note:</strong> This record is from the supplied dataset. Always verify current eligibility and deadlines on the official department portal before applying.
              </div>
            </section>

            {/* Scheme Details */}
            <section className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-3">
              <h2 className="font-headline text-xl font-semibold text-navy">
                Scheme Overview &amp; Benefits
              </h2>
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
            <section className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-3">
              <h2 className="font-headline text-xl font-semibold text-navy">
                Eligibility &amp; Key Rules
              </h2>
              {scheme.eligibility ? (
                <p className="text-sm text-gov-text whitespace-pre-line leading-relaxed">
                  {scheme.eligibility}
                </p>
              ) : (
                <p className="text-sm text-gov-text">
                  The supplied dataset does not list structured eligibility rules for this record.
                </p>
              )}
            </section>

            {/* Interactive Document Checklist */}
            <section
              id="checklist"
              className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-headline text-xl font-semibold text-navy">
                    Required Documents Checklist
                  </h2>
                  <p className="text-xs text-gov-text mt-0.5">
                    Check off documents you have and save this checklist to your Profile{isGuest ? " (saved locally in Guest Mode)" : ""}.
                  </p>
                </div>
                {scheme.documents_items.length > 0 && (
                  <div className="flex items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => void saveChecklist()}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden="true">
                        playlist_add_check
                      </span>
                      <span>Save Checklist</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="min-h-[40px] px-3 py-2 rounded border border-gov-grey bg-light-surface text-navy hover:bg-gov-light text-sm font-medium cursor-pointer"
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
                    const isChecked = Boolean(checked[index]);
                    return (
                      <label
                        key={`${item}-${index}`}
                        className={`p-3.5 rounded border flex items-center justify-between gap-3 cursor-pointer ${
                          isChecked
                            ? "border-light-secondary bg-light-secondary-container/40"
                            : "border-gov-grey bg-light-surface"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              const next = checked.map((value, at) =>
                                at === index ? !value : value,
                              );
                              setChecked(next);
                              void persistChecklistProgress(next);
                            }}
                            className="w-5 h-5 rounded border-input-border text-gov-primary focus:ring-gov-primary"
                          />
                          <span className="text-sm font-medium text-navy">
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
                  No document requirements are listed for this record in dataset.csv.
                </p>
              )}
            </section>

            {/* Application Steps */}
            <section className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-3">
              <h2 className="font-headline text-xl font-semibold text-navy">
                Application Process
              </h2>
              {scheme.application ? (
                <p className="text-sm text-gov-text whitespace-pre-line leading-relaxed">
                  {scheme.application}
                </p>
              ) : (
                <p className="text-sm text-gov-text">
                  The supplied dataset does not include application steps for this record.
                </p>
              )}
            </section>
          </div>

          {/* Right: Sahayak RAG Chatbot Panel (5 cols) */}
          <aside
            aria-label="Sahayak RAG Assistant"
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
                    Sahayak RAG Assistant
                  </h2>
                  <p className="text-xs text-navy">
                    Grounded in this scheme&apos;s dataset record
                  </p>
                </div>
              </div>
            </div>

            {/* Chat Messages */}
            <div
              className="p-4 flex flex-col gap-4 max-h-[460px] min-h-[260px] overflow-y-auto bg-light-surface"
              aria-live="polite"
            >
              {messages.length === 0 && (
                <div className="bg-gov-light border border-gov-grey rounded p-4 text-sm text-gov-text">
                  <strong className="text-navy block mb-1">
                    Ask Sahayak about {scheme.name}
                  </strong>
                  Ask about required documents, eligibility rules, benefits, or application steps. Sahayak cites exact passages from the dataset.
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
                      {msg.citations?.map((cit, cIdx) => (
                        <details
                          key={`${cit.scheme_slug}-${cit.field}-${cIdx}`}
                          className="bg-gov-light border border-gov-grey rounded p-2.5 text-xs"
                        >
                          <summary className="font-semibold text-navy cursor-pointer">
                            Source: {cit.field} ({cit.source})
                          </summary>
                          <blockquote className="mt-2 text-gov-text whitespace-pre-line">
                            {cit.excerpt}
                          </blockquote>
                        </details>
                      ))}
                      {msg.checklistItems && msg.checklistItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void saveChecklist(msg.checklistItems)}
                          className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-surface border border-gov-primary text-gov-primary hover:bg-gov-light text-xs font-semibold cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-base" aria-hidden="true">
                            bookmark_add
                          </span>
                          <span>Save this checklist ({msg.checklistItems.length} items)</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="text-xs text-gov-text italic">
                  Searching scheme record...
                </div>
              )}
            </div>

            {/* Quick Prompts + Input */}
            <div className="p-4 bg-gov-light border-t border-gov-grey flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void askQuestionText("What documents are required?")}
                  className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy hover:border-gov-primary text-xs font-medium cursor-pointer"
                >
                  What documents are required?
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
                  onClick={() => void askQuestionText("How do I apply?")}
                  className="px-3 py-1 rounded bg-light-surface border border-gov-grey text-navy hover:border-gov-primary text-xs font-medium cursor-pointer"
                >
                  How to apply?
                </button>
              </div>

              <form onSubmit={handleRagSubmit} className="flex flex-wrap items-center gap-2">
                <label htmlFor="rag-input" className="sr-only">
                  Ask Sahayak a question
                </label>
                <input
                  id="rag-input"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about eligibility or documents..."
                  className="min-w-[180px] flex-1 h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                />
                <VoiceInputButton onTranscript={setQuestion} />
                <button
                  type="submit"
                  disabled={sending || !question.trim()}
                  aria-label="Send question"
                  className="w-11 h-11 rounded bg-gov-primary text-on-gov-primary hover:bg-navy disabled:opacity-50 flex items-center justify-center shrink-0 cursor-pointer"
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
