"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { askAssistant, fetchScheme } from "../lib/api";
import {
  getChecklists,
  getSavedSchemes,
  setChecklists,
  setSavedSchemes,
  type SavedChecklist,
} from "../lib/storage";
import type { ChatCitation, Scheme } from "../lib/types";
import { syncWorkspaceValue } from "../lib/supabase-workspace";

type Message = { role: "assistant" | "citizen"; text: string; citations?: ChatCitation[] };

export function SchemeDetailClient() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const [scheme, setScheme] = useState<Scheme | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<boolean[]>([]);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchScheme(slug)
      .then((value) => {
        if (!active) return;
        setScheme(value);
        setChecked(value.documents_items.map(() => false));
        setSaved(getSavedSchemes().includes(slug));
      })
      .catch((reason: Error) => active && setError(reason.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [slug]);

  async function toggleSaved() {
    const current = getSavedSchemes();
    const next = current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug];
    setSavedSchemes(next);
    setSaved(!saved);
    await syncWorkspaceValue("savedSchemes", next);
  }

  async function saveChecklist() {
    if (!scheme || !scheme.documents_items.length) return;
    const item: SavedChecklist = {
      schemeSlug: scheme.slug,
      schemeName: scheme.name,
      items: scheme.documents_items.map((label, index) => ({ label, checked: Boolean(checked[index]) })),
      updatedAt: new Date().toISOString(),
    };
    const current = getChecklists().filter((entry) => entry.schemeSlug !== scheme.slug);
    const next = [item, ...current];
    setChecklists(next);
    await syncWorkspaceValue("checklists", next);
  }

  async function sendQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = question.trim();
    if (!message || sending) return;
    setQuestion("");
    setMessages((current) => [...current, { role: "citizen", text: message }]);
    setSending(true);
    try {
      const response = await askAssistant(message, slug);
      setMessages((current) => [...current, { role: "assistant", text: response.answer, citations: response.citations }]);
    } catch (reason) {
      setMessages((current) => [...current, {
        role: "assistant",
        text: reason instanceof Error ? `I couldn't reach the Sahayak service: ${reason.message}` : "I couldn't reach the Sahayak service.",
      }]);
    } finally {
      setSending(false);
    }
  }

  if (loading) return <main className="page-width page-state">Loading scheme details…</main>;
  if (error || !scheme) {
    return <main className="page-width page-state"><div className="notice notice-error"><strong>Scheme unavailable</strong><p>{error || "This scheme was not found in the supplied dataset."}</p><Link className="text-link" href="/">Return to browse →</Link></div></main>;
  }

  return (
    <main className="detail-page page-width">
      <Link href="/" className="back-link">← Back to browse</Link>
      <div className="detail-grid">
        <div className="detail-main">
          <section className="detail-hero panel">
            <div className="detail-title-row">
              <div>
                <span className="tag">{scheme.category}</span>
                <h1>{scheme.name}</h1>
                <p className="scheme-level">{scheme.level} · Listed in the supplied dataset</p>
              </div>
              <button className={`button button-save ${saved ? "is-saved" : ""}`} onClick={() => void toggleSaved()} aria-pressed={saved}>
                <span aria-hidden="true">{saved ? "★" : "☆"}</span>{saved ? "Saved" : "Save scheme"}
              </button>
            </div>
            <div className="dataset-caveat"><strong>About this information</strong><p>This record comes from the supplied dataset. Scheme terms may change; confirm current eligibility, benefits, and application instructions with the official department.</p></div>
          </section>

          <section className="panel info-panel">
            <div className="panel-heading"><div><span className="eyebrow">AT A GLANCE</span><h2>What the record says</h2></div><span className="section-mark">✳</span></div>
            <InfoBlock title="Benefits" text={scheme.benefits} />
            <InfoBlock title="Scheme details" text={scheme.details} />
          </section>

          <section className="panel info-panel">
            <div className="panel-heading"><div><span className="eyebrow">REVIEW BEFORE YOU APPLY</span><h2>Eligibility information</h2></div></div>
            {scheme.eligibility ? <p className="long-copy">{scheme.eligibility}</p> : <p className="muted">The supplied dataset does not include eligibility information for this record.</p>}
            <p className="inline-caveat">This is source information, not a personal eligibility decision.</p>
          </section>

          <section className="panel checklist-panel" id="checklist">
            <div className="panel-heading"><div><span className="eyebrow">YOUR PREPARATION LIST</span><h2>Document checklist</h2></div></div>
            {scheme.documents_items.length ? (
              <>
                <p className="muted">Checklist items are taken from the dataset text. Confirm the current list with the official scheme source.</p>
                <div className="checklist-items">
                  {scheme.documents_items.map((item, index) => (
                    <label className={`checklist-row ${checked[index] ? "checked" : ""}`} key={`${item}-${index}`}>
                      <input type="checkbox" checked={Boolean(checked[index])} onChange={() => setChecked((current) => current.map((value, at) => at === index ? !value : value))} />
                      <span>{item}</span><small>{checked[index] ? "Ready" : "To check"}</small>
                    </label>
                  ))}
                </div>
                <div className="checklist-actions">
                  <button className="button button-primary" onClick={() => void saveChecklist()}>Save checklist to profile</button>
                  <button className="button button-outline" onClick={() => window.print()}>Print checklist</button>
                </div>
              </>
            ) : <p className="empty-inline">No document requirements are listed for this record. Sahayak will not invent a checklist.</p>}
          </section>

          <section className="panel info-panel">
            <div className="panel-heading"><div><span className="eyebrow">HOW TO APPLY</span><h2>Application information</h2></div></div>
            {scheme.application ? <p className="long-copy">{scheme.application}</p> : <p className="muted">The supplied dataset does not include application instructions for this record.</p>}
          </section>
        </div>

        <aside className="assistant-panel panel" aria-label="Sahayak assistant">
          <div className="assistant-header"><span className="assistant-icon">✳</span><div><strong>Sahayak</strong><small>Answers grounded in the dataset</small></div><span className="online-indicator">Source mode</span></div>
          <div className="assistant-intro"><strong>What would you like to understand?</strong><p>Ask about details, benefits, eligibility text, or documents. I’ll cite the matching passage and won’t make an eligibility decision.</p></div>
          <div className="chat-messages" aria-live="polite">
            {!messages.length && <div className="suggested-questions"><span>Try asking</span><button onClick={() => setQuestion("What documents are listed?")}>What documents are listed?</button><button onClick={() => setQuestion("What does this scheme provide?")}>What does this scheme provide?</button><button onClick={() => setQuestion("What does the eligibility text say?")}>What does the eligibility text say?</button></div>}
            {messages.map((message, index) => (
              <article className={`chat-message ${message.role}`} key={`${message.role}-${index}`}>
                <p>{message.text}</p>
                {message.citations?.map((citation, citationIndex) => (
                  <details className="citation" key={`${citation.scheme_slug}-${citation.field}-${citationIndex}`}>
                    <summary>Source: {citation.scheme_name} · {citation.field}</summary>
                    <blockquote>{citation.excerpt}</blockquote>
                    <small>{citation.source}</small>
                  </details>
                ))}
              </article>
            ))}
            {sending && <p className="typing-status">Searching source text…</p>}
          </div>
          <form className="chat-form" onSubmit={sendQuestion}>
            <label className="sr-only" htmlFor="sahayak-question">Ask Sahayak</label>
            <textarea id="sahayak-question" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Ask about this scheme…" rows={2} maxLength={1000} />
            <button className="button button-primary" type="submit" disabled={sending || !question.trim()}>Ask <span aria-hidden="true">↑</span></button>
          </form>
          <p className="assistant-disclaimer">Guidance only · Verify with the official department</p>
        </aside>
      </div>
    </main>
  );
}

function InfoBlock({ title, text }: { title: string; text: string }) {
  return <div className="info-block"><h3>{title}</h3>{text ? <p className="long-copy">{text}</p> : <p className="muted">Not listed in the supplied dataset.</p>}</div>;
}
