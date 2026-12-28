"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { fetchScheme } from "../lib/api";
import {
  CHECKLIST_KEY,
  DOCUMENTS_KEY,
  CLOUD_STATUS_KEY,
  EMPTY_CHECKLISTS,
  EMPTY_DOCUMENTS,
  EMPTY_PROFILE,
  EMPTY_SAVED_SCHEMES,
  PROFILE_KEY,
  SAVED_KEY,
  setDocuments,
  setChecklists,
  setProfile,
  type CitizenDocument,
} from "../lib/storage";
import type { Scheme } from "../lib/types";
import { useStoredValue } from "../lib/use-stored-value";
import { restoreWorkspace, syncWorkspaceValue } from "../lib/supabase-workspace";

export function ProfileClient() {
  const profile = useStoredValue(PROFILE_KEY, EMPTY_PROFILE);
  const documents = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);
  const checklists = useStoredValue(CHECKLIST_KEY, EMPTY_CHECKLISTS);
  const savedSlugs = useStoredValue(SAVED_KEY, EMPTY_SAVED_SCHEMES);
  const cloudStatus = useStoredValue(CLOUD_STATUS_KEY, "Supabase status not checked yet.");
  const [savedSchemes, setSavedSchemes] = useState<Scheme[]>([]);
  const [documentName, setDocumentName] = useState("");
  const [documentStatus, setDocumentStatus] = useState<CitizenDocument["status"]>("Have it");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void restoreWorkspace();
  }, []);

  useEffect(() => {
    Promise.all(savedSlugs.map((slug) => fetchScheme(slug)))
      .then(setSavedSchemes)
      .catch((error: Error) => setNotice(`Some saved scheme details could not be loaded: ${error.message}`));
  }, [savedSlugs]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfile(profile);
    const result = await syncWorkspaceValue("profile", profile);
    setNotice(result.message);
  }

  async function addDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = documentName.trim();
    if (!name) return;
    const next = [{ id: crypto.randomUUID(), name, status: documentStatus }, ...documents];
    setDocuments(next);
    setDocumentName("");
    const result = await syncWorkspaceValue("documents", next);
    setNotice(result.message);
  }

  async function removeDocument(id: string) {
    const next = documents.filter((document) => document.id !== id);
    setDocuments(next);
    const result = await syncWorkspaceValue("documents", next);
    setNotice(result.message);
  }

  async function updateChecklist(slug: string, index: number) {
    const next = checklists.map((checklist) => checklist.schemeSlug !== slug ? checklist : {
      ...checklist,
      updatedAt: new Date().toISOString(),
      items: checklist.items.map((item, at) => at === index ? { ...item, checked: !item.checked } : item),
    });
    setChecklists(next);
    const result = await syncWorkspaceValue("checklists", next);
    setNotice(result.message);
  }

  return (
    <main className="profile-page page-width">
      <section className="profile-heading">
        <div><span className="eyebrow">YOUR SEVARTH SPACE</span><h1>Profile &amp; saved work</h1><p>Keep your scheme shortlist, document records, and checklists together.</p></div>
        <span className="profile-avatar" aria-hidden="true">{profile.name ? profile.name.trim().slice(0, 1).toUpperCase() : "S"}</span>
      </section>
      <div className="privacy-notice"><strong>Demo privacy note</strong><p>This prototype stores profile details, document names, and saved items in this browser only. It does not upload documents. Do not enter Aadhaar, bank details, or real sensitive information.</p></div>
      {notice && <p className="inline-status" role="status">{notice}</p>}
      <p className="cloud-status" role="status">{cloudStatus}</p>
      <div className="profile-grid">
        <section className="panel profile-card">
          <div className="panel-heading"><div><span className="eyebrow">BASIC DETAILS</span><h2>Your profile</h2></div></div>
          <form className="profile-form" onSubmit={saveProfile}>
            <label>Preferred name<input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} maxLength={80} /></label>
            <label>State / Union Territory<input value={profile.state} onChange={(event) => setProfile({ ...profile, state: event.target.value })} maxLength={80} placeholder="Optional" /></label>
            <label>Occupation or life stage<input value={profile.occupation} onChange={(event) => setProfile({ ...profile, occupation: event.target.value })} maxLength={80} placeholder="For example: student, farmer" /></label>
            <label>Annual income (optional)<input value={profile.annualIncome} onChange={(event) => setProfile({ ...profile, annualIncome: event.target.value })} maxLength={40} placeholder="Leave blank if unsure" /></label>
            <button className="button button-primary" type="submit">Save profile</button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">DOCUMENT RECORDS</span><h2>My documents</h2></div><span className="section-mark">＋</span></div>
          <p className="muted">Add a reminder that you have a document. File upload and verification are not enabled in this demo.</p>
          <form className="document-add-form" onSubmit={addDocument}>
            <label className="sr-only" htmlFor="document-name">Document name</label>
            <input id="document-name" value={documentName} onChange={(event) => setDocumentName(event.target.value)} placeholder="Document name, e.g. income certificate" maxLength={100} />
            <label className="sr-only" htmlFor="document-status">Document status</label>
            <select id="document-status" value={documentStatus} onChange={(event) => setDocumentStatus(event.target.value as CitizenDocument["status"])}><option>Have it</option><option>Need to get</option></select>
            <button className="button button-primary" type="submit" disabled={!documentName.trim()}>Add</button>
          </form>
          <div className="vault-list">
            {!documents.length && <p className="empty-inline">No document records yet. Add a reminder above.</p>}
            {documents.map((document) => <div className="vault-row" key={document.id}><span className="document-icon">▤</span><span><strong>{document.name}</strong><small>{document.status} · saved on this browser</small></span><button className="icon-button" aria-label={`Remove ${document.name}`} onClick={() => removeDocument(document.id)}>×</button></div>)}
          </div>
        </section>

        <section className="panel profile-span">
          <div className="panel-heading"><div><span className="eyebrow">YOUR SHORTLIST</span><h2>Saved schemes <span className="count-pill">{savedSlugs.length}</span></h2></div><Link className="text-link" href="/">Browse more →</Link></div>
          {!savedSlugs.length ? <p className="empty-inline">No saved schemes yet. Browse the catalog and save a scheme to keep it here.</p> : savedSchemes.length ? <div className="saved-grid">{savedSchemes.map((scheme) => <article className="saved-card" key={scheme.slug}><span className="tag">{scheme.level}</span><h3>{scheme.name}</h3><p>{scheme.category}</p><Link href={`/schemes/${encodeURIComponent(scheme.slug)}`}>Open scheme →</Link></article>)}</div> : <p className="muted">Loading saved scheme details…</p>}
        </section>

        <section className="panel profile-span">
          <div className="panel-heading"><div><span className="eyebrow">YOUR PREPARATION</span><h2>Saved checklists <span className="count-pill">{checklists.length}</span></h2></div></div>
          {!checklists.length ? <p className="empty-inline">When you save a checklist from a scheme page, it will appear here.</p> : <div className="profile-checklists">{checklists.map((checklist) => <article className="profile-checklist" key={checklist.schemeSlug}><div className="checklist-title"><div><h3>{checklist.schemeName}</h3><small>{checklist.items.filter((item) => item.checked).length} of {checklist.items.length} checked</small></div><Link href={`/schemes/${encodeURIComponent(checklist.schemeSlug)}`}>Open scheme →</Link></div>{checklist.items.map((item, index) => <label key={`${item.label}-${index}`} className="compact-check"><input type="checkbox" checked={item.checked} onChange={() => updateChecklist(checklist.schemeSlug, index)} /><span>{item.label}</span></label>)}</article>)}</div>}
        </section>
      </div>
    </main>
  );
}
