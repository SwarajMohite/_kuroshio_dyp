"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { fetchScheme, suggestSchemes } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import {
  CHECKLIST_KEY,
  CLOUD_STATUS_KEY,
  DOCUMENTS_KEY,
  EMPTY_CHECKLISTS,
  EMPTY_DOCUMENTS,
  EMPTY_PROFILE,
  EMPTY_SAVED_SCHEMES,
  PROFILE_KEY,
  SAVED_KEY,
  setChecklists,
  setDocuments,
  setProfile,
  setSavedSchemes,
  type CitizenDocument,
} from "../lib/storage";
import type { Scheme, SuggestMatch } from "../lib/types";
import { useStoredValue } from "../lib/use-stored-value";
import { syncWorkspaceValue } from "../lib/supabase-workspace";
import {
  getDocumentDownloadUrl,
  removeDocumentFile,
  uploadDocumentFile,
} from "../lib/supabase-documents";

export function ProfileClient() {
  const { user, isGuest, openAuthModal, signOut, showToast } = useAuth();
  const profile = useStoredValue(PROFILE_KEY, EMPTY_PROFILE);
  const documents = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);
  const checklists = useStoredValue(CHECKLIST_KEY, EMPTY_CHECKLISTS);
  const savedSlugs = useStoredValue(SAVED_KEY, EMPTY_SAVED_SCHEMES);
  const cloudStatus = useStoredValue(
    CLOUD_STATUS_KEY,
    "Guest Mode active. Sign in to sync personal info & documents.",
  );

  const [savedSchemes, setSavedSchemesList] = useState<Scheme[]>([]);
  const [profileSuggestions, setProfileSuggestions] = useState<SuggestMatch[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [documentName, setDocumentName] = useState("");
  const [documentStatus, setDocumentStatus] =
    useState<CitizenDocument["status"]>("Have it");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [uploadConsent, setUploadConsent] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (isGuest) return;
    const hasCriteria =
      profile.state.trim() ||
      profile.occupation.trim() ||
      profile.annualIncome.trim();
    if (!hasCriteria) return;

    let active = true;
    suggestSchemes({
      state: profile.state,
      occupation: profile.occupation,
      income: profile.annualIncome,
      limit: 4,
    })
      .then((res) => {
        if (active) setProfileSuggestions(res.items);
      })
      .catch(() => {
        if (active) setProfileSuggestions([]);
      })
      .finally(() => {
        if (active) setSuggestLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isGuest, profile.state, profile.occupation, profile.annualIncome]);

  useEffect(() => {
    let active = true;
    Promise.all(
      savedSlugs.map((slug) => fetchScheme(slug).catch(() => null)),
    ).then((items) => {
      if (active) {
        setSavedSchemesList(items.filter((x): x is Scheme => x !== null));
      }
    });
    return () => {
      active = false;
    };
  }, [savedSlugs]);

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isGuest) {
      openAuthModal("Sign in or create an account to save your personal details.");
      return;
    }
    setProfile(profile);
    const result = await syncWorkspaceValue("profile", profile);
    showToast(result.message);
  }

  async function handleAddDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isGuest) {
      openAuthModal("Sign in or create an account to add documents to your Vault.");
      return;
    }
    const name = documentName.trim() || documentFile?.name || "";
    if (!name) return;
    if (documentFile && !uploadConsent) {
      showToast("Confirm the upload notice before sending this file to Supabase.");
      return;
    }

    setUploading(true);
    try {
      const uploaded = documentFile
        ? await uploadDocumentFile(documentFile)
        : undefined;
      const next: CitizenDocument[] = [
        {
          id: crypto.randomUUID(),
          name,
          status: documentStatus,
          ...uploaded,
        },
        ...documents,
      ];
      if (documentFile) {
        if (!uploaded) {
          throw new Error("The selected file could not be prepared for upload.");
        }
        const result = await syncWorkspaceValue("documents", next);
        if (!result.synced) {
          try {
            await removeDocumentFile(uploaded.storagePath);
          } catch (cleanupError) {
            const detail = cleanupError instanceof Error
              ? cleanupError.message
              : "The uploaded file could not be removed.";
            showToast(`${result.message} Cleanup also failed: ${detail}`);
            return;
          }
          showToast(result.message);
          return;
        }
        setDocuments(next);
        showToast(`${name} uploaded to your private Supabase vault.`);
      } else {
        setDocuments(next);
        const result = await syncWorkspaceValue("documents", next);
        showToast(result.synced ? `${name} added to your Document Vault!` : result.message);
      }
      setDocumentName("");
      setDocumentFile(null);
      setUploadConsent(false);
      const fileInput = document.getElementById("vault-file") as HTMLInputElement | null;
      if (fileInput) fileInput.value = "";
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not add this document.");
    } finally {
      setUploading(false);
    }
  }

  async function toggleDocumentStatus(id: string) {
    if (isGuest) return;
    const next: CitizenDocument[] = documents.map((doc) =>
      doc.id === id
        ? {
            ...doc,
            status: doc.status === "Have it" ? "Need to get" : "Have it",
          }
        : doc,
    );
    setDocuments(next);
    await syncWorkspaceValue("documents", next);
  }

  async function removeDocument(id: string) {
    if (isGuest) return;
    const target = documents.find((doc) => doc.id === id);
    const next = documents.filter((doc) => doc.id !== id);
    const result = await syncWorkspaceValue("documents", next);
    if (!result.synced) {
      showToast(result.message);
      return;
    }
    setDocuments(next);
    if (target?.storagePath) {
      try {
        await removeDocumentFile(target.storagePath);
      } catch (error) {
        const detail = error instanceof Error
          ? error.message
          : "Could not delete the stored file.";
        const rollback = await syncWorkspaceValue("documents", documents);
        if (rollback.synced) {
          setDocuments(documents);
          showToast(`${detail} The document record was restored.`);
        } else {
          showToast(
            `${detail} The account record was removed, but the file may remain in private storage. ${rollback.message}`,
          );
        }
        return;
      }
    }
    showToast("Document removed.");
  }

  async function openDocument(storagePath: string) {
    try {
      const signedUrl = await getDocumentDownloadUrl(storagePath);
      window.open(signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not open this document.");
    }
  }

  async function updateChecklistItem(slug: string, index: number) {
    const next = checklists.map((checklist) =>
      checklist.schemeSlug !== slug
        ? checklist
        : {
            ...checklist,
            updatedAt: new Date().toISOString(),
            items: checklist.items.map((item, at) =>
              at === index ? { ...item, checked: !item.checked } : item,
            ),
          },
    );
    setChecklists(next);
    await syncWorkspaceValue("checklists", next);
  }

  async function removeSavedScheme(slug: string) {
    const next = savedSlugs.filter((s) => s !== slug);
    setSavedSchemes(next);
    showToast("Removed from Saved Schemes.");
    await syncWorkspaceValue("savedSchemes", next);
  }

  const displayName =
    profile.name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    "Guest Citizen";

  const initials = displayName.trim().slice(0, 2).toUpperCase() || "GC";

  return (
    <main className="flex-1 bg-gov-light">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-8">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-semibold text-navy">
              Citizen Profile &amp; Document Vault
            </h1>
            <p className="text-sm text-gov-text mt-1 max-w-[720px]">
              Keep your personal details, saved schemes, Sahayak RAG checklists, and document readiness in one place.
            </p>
          </div>
          {!isGuest && (
            <div className="flex items-center gap-3 bg-light-surface border border-gov-grey rounded px-4 py-2">
              <span className="text-xs text-gov-text">
                Signed in as <strong className="text-navy">{user?.email}</strong>
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="text-xs font-semibold text-gov-primary hover:underline cursor-pointer"
              >
                Sign out
              </button>
            </div>
          )}
        </div>

        {/* Auth / Guest Mode Status Banner */}
        {isGuest ? (
          <div className="bg-gov-sky/40 border border-gov-primary rounded p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-2xl text-navy mt-0.5" aria-hidden="true">
                lock_open
              </span>
              <div>
                <strong className="text-navy block">
                  You are currently in Guest Mode
                </strong>
                <p className="text-sm text-navy/90">
                  Saved schemes and checklists work in your browser. Create a free account or sign in with Supabase to add personal details and save your Document Vault.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                openAuthModal(
                  "Create an account or sign in to add personal info and store your Document Vault in Supabase.",
                )
              }
              className="shrink-0 px-5 py-2.5 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer"
            >
              Sign In / Create Account
            </button>
          </div>
        ) : (
          <p className="text-xs text-gov-text bg-light-surface border border-gov-grey rounded px-4 py-2.5">
            {cloudStatus}
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Personal Details (5 cols) — Gated behind Supabase Auth */}
          <section
            aria-labelledby="profile-details-heading"
            className="lg:col-span-5 bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4"
          >
            <div className="flex items-center gap-3">
              <span className="w-12 h-12 rounded bg-gov-light border border-gov-grey text-navy flex items-center justify-center font-headline text-lg font-semibold">
                {initials}
              </span>
              <div>
                <h2
                  id="profile-details-heading"
                  className="font-headline text-lg font-semibold text-navy"
                >
                  Personal Details
                </h2>
                <p className="text-xs text-gov-text">
                  {isGuest
                    ? "Requires account sign-in"
                    : "Synced with your Supabase account"}
                </p>
              </div>
            </div>

            {isGuest ? (
              <div className="p-5 rounded bg-gov-light border border-gov-grey flex flex-col items-start gap-3">
                <div className="flex items-center gap-2 text-navy font-semibold text-sm">
                  <span className="material-symbols-outlined text-lg text-gov-primary" aria-hidden="true">
                    lock
                  </span>
                  <span>Sign in required to add personal info</span>
                </div>
                <p className="text-xs text-gov-text">
                  To protect your personal details and sync them across sessions, please sign in or create an account.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    openAuthModal(
                      "Sign in or create an account to save your personal details in Supabase.",
                    )
                  }
                  className="px-4 py-2 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer"
                >
                  Sign In to Edit Profile
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
                <div>
                  <label
                    htmlFor="prof-name"
                    className="block text-sm font-semibold text-navy mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    value={profile.name}
                    onChange={(e) =>
                      setProfile({ ...profile, name: e.target.value })
                    }
                    placeholder="e.g. Ramesh Patil"
                    className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="prof-state"
                      className="block text-sm font-semibold text-navy mb-1"
                    >
                      State / UT
                    </label>
                    <input
                      id="prof-state"
                      type="text"
                      value={profile.state}
                      onChange={(e) =>
                        setProfile({ ...profile, state: e.target.value })
                      }
                      placeholder="e.g. Maharashtra"
                      className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="prof-occ"
                      className="block text-sm font-semibold text-navy mb-1"
                    >
                      Occupation
                    </label>
                    <input
                      id="prof-occ"
                      type="text"
                      value={profile.occupation}
                      onChange={(e) =>
                        setProfile({ ...profile, occupation: e.target.value })
                      }
                      placeholder="e.g. Farmer, Student"
                      className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="prof-inc"
                    className="block text-sm font-semibold text-navy mb-1"
                  >
                    Annual Income
                  </label>
                  <input
                    id="prof-inc"
                    type="text"
                    value={profile.annualIncome}
                    onChange={(e) =>
                      setProfile({ ...profile, annualIncome: e.target.value })
                    }
                    placeholder="e.g. ₹1,20,000"
                    className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                  />
                </div>

                <button
                  type="submit"
                  className="mt-2 h-11 px-5 rounded bg-gov-primary text-on-gov-primary hover:bg-navy font-semibold text-sm cursor-pointer transition-colors"
                >
                  Save Profile Details
                </button>
              </form>
            )}
          </section>

          {/* Right: Document Vault + Saved Schemes & Checklists (7 cols) */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            {/* My Documents Vault — Gated behind Supabase Auth */}
            <section
              aria-labelledby="vault-heading"
              className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4"
            >
              <div>
                <h2
                  id="vault-heading"
                  className="font-headline text-xl font-semibold text-navy"
                >
                  My Documents Vault
                </h2>
                <p className="text-xs text-gov-text mt-0.5">
                  Upload demo-safe files to your private Supabase vault and track document readiness across schemes.
                </p>
              </div>

              {isGuest ? (
                <div className="p-5 rounded bg-gov-light border border-gov-grey flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <span className="material-symbols-outlined text-lg text-gov-primary mt-0.5" aria-hidden="true">
                      lock
                    </span>
                    <div>
                      <strong className="text-sm text-navy block">
                        Document Vault requires an account
                      </strong>
                      <p className="text-xs text-gov-text">
                        Sign in or create an account to add documents and auto-match them against scheme checklists.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal(
                        "Sign in or create an account to manage your Document Vault in Supabase.",
                      )
                    }
                    className="shrink-0 px-4 py-2 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-xs font-semibold cursor-pointer"
                  >
                    Sign In to Unlock Vault
                  </button>
                </div>
              ) : (
                <>
                  <form
                    onSubmit={handleAddDocument}
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="text"
                      value={documentName}
                      onChange={(e) => setDocumentName(e.target.value)}
                      placeholder="e.g. Income Certificate, Caste Certificate"
                      className="flex-1 h-10 px-3 rounded border border-input-border text-sm focus:outline-none focus:border-gov-primary"
                    />
                    <select
                      value={documentStatus}
                      onChange={(e) =>
                        setDocumentStatus(
                          e.target.value as CitizenDocument["status"],
                        )
                      }
                      className="h-10 px-3 rounded border border-input-border bg-light-surface text-sm"
                    >
                      <option value="Have it">Have it</option>
                      <option value="Need to get">Need to get</option>
                    </select>
                    <label className="flex min-h-10 items-center rounded border border-input-border bg-light-surface px-3 text-xs text-gov-text">
                      <span className="sr-only">Choose a PDF, JPG, or PNG file</span>
                      <input
                        id="vault-file"
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          setDocumentFile(file);
                          setUploadConsent(false);
                          if (file && !documentName.trim()) {
                            setDocumentName(file.name.replace(/\.[^.]+$/, ""));
                          }
                        }}
                        className="max-w-48 text-[10px]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={uploading}
                      className="inline-flex items-center justify-center gap-1 h-10 px-4 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden="true">
                        {uploading ? "hourglass_top" : documentFile ? "upload_file" : "add"}
                      </span>
                      <span>{uploading ? "Uploading…" : documentFile ? "Upload" : "Add record"}</span>
                    </button>
                  </form>
                  {documentFile && (
                    <label className="flex items-start gap-2 rounded border border-warning-container bg-warning-container/40 p-3 text-xs text-on-warning-container">
                      <input
                        type="checkbox"
                        checked={uploadConsent}
                        onChange={(event) => setUploadConsent(event.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        I confirm this is a synthetic or redacted test file and consent to upload it to my private Supabase vault. Do not upload Aadhaar, bank, or unredacted personal documents in this demo.
                      </span>
                    </label>
                  )}
                  <p className="text-[11px] text-gov-text">
                    Only PDF, JPG, or PNG up to 8 MB. Files go to private Supabase Storage; their metadata is saved in your Supabase account. Use synthetic or redacted test documents only.
                  </p>

                  {documents.length === 0 ? (
                    <p className="text-sm text-gov-text py-2">
                      No documents added yet. Add documents you hold above.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3.5 rounded border border-gov-grey bg-light-surface flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3">
                            <span className="material-symbols-outlined text-xl text-gov-blue" aria-hidden="true">
                              description
                            </span>
                            <span className="font-medium text-sm text-navy">
                              {doc.name}
                              <small className="block text-[10px] text-gov-text">
                                {doc.storagePath ? "Private file uploaded" : "Document record only"}
                              </small>
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {doc.storagePath && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (doc.storagePath) void openDocument(doc.storagePath);
                                }}
                                className="text-xs font-semibold text-gov-primary hover:underline"
                              >
                                Open
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void toggleDocumentStatus(doc.id)}
                              className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                                doc.status === "Have it"
                                  ? "bg-success-container text-on-success-container"
                                  : "bg-warning-container text-on-warning-container"
                              }`}
                            >
                              {doc.status}
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeDocument(doc.id)}
                              aria-label={`Remove ${doc.name}`}
                              className="p-1 text-gov-text hover:text-light-error cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-lg" aria-hidden="true">
                                delete
                              </span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Saved Schemes & RAG Checklists (Works in Guest Mode & Signed-in Mode) */}
            <section
              id="saved"
              aria-labelledby="saved-heading"
              className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-5"
            >
              <div className="flex items-center justify-between">
                <h2
                  id="saved-heading"
                  className="font-headline text-xl font-semibold text-navy"
                >
                  Saved Schemes &amp; RAG Checklists
                </h2>
                <span className="text-xs font-medium text-gov-text">
                  {savedSchemes.length} schemes • {checklists.length} checklists
                </span>
              </div>

              {savedSchemes.length === 0 ? (
                <div className="p-4 rounded bg-gov-light border border-gov-grey text-sm text-gov-text">
                  No schemes saved yet.{" "}
                  <Link href="/" className="text-gov-primary font-semibold hover:underline">
                    Browse schemes →
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {savedSchemes.map((s) => (
                    <div
                      key={s.slug}
                      className="p-4 rounded border border-gov-grey bg-light-surface flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container text-xs font-medium">
                            {s.category}
                          </span>
                          <button
                            type="button"
                            onClick={() => void removeSavedScheme(s.slug)}
                            className="text-xs text-gov-text hover:text-light-error cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <h3 className="font-semibold text-sm text-navy mt-2">
                          {s.name}
                        </h3>
                        <p className="text-xs text-gov-text mt-1">
                          {s.level} Level
                        </p>
                      </div>
                      <Link
                        href={`/schemes/${encodeURIComponent(s.slug)}`}
                        className="text-xs font-semibold text-gov-primary hover:underline"
                      >
                        Open Scheme &amp; Sahayak →
                      </Link>
                    </div>
                  ))}
                </div>
              )}

              {/* Saved Checklists with interactive progress tracking */}
              {checklists.length > 0 && (
                <div className="pt-4 border-t border-gov-grey flex flex-col gap-3">
                  <h3 className="text-sm font-semibold text-navy">
                    Saved Document Checklists
                  </h3>
                  {checklists.map((cl) => {
                    const readyCount = cl.items.filter((i) => i.checked).length;
                    return (
                      <div
                        key={cl.schemeSlug}
                        className="p-4 rounded border border-gov-grey bg-gov-light flex flex-col gap-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            href={`/schemes/${encodeURIComponent(cl.schemeSlug)}#checklist`}
                            className="font-semibold text-sm text-navy hover:text-gov-primary hover:underline"
                          >
                            {cl.schemeName}
                          </Link>
                          <span className="px-2 py-0.5 rounded bg-light-surface border border-gov-grey text-xs font-medium text-navy">
                            {readyCount} / {cl.items.length} ready
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {cl.items.map((item, idx) => (
                            <label
                              key={`${cl.schemeSlug}-${idx}`}
                              className="flex items-center gap-2 text-xs text-gov-text cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={item.checked}
                                onChange={() =>
                                  void updateChecklistItem(cl.schemeSlug, idx)
                                }
                                className="w-4 h-4 rounded border-input-border text-gov-primary"
                              />
                              <span
                                className={
                                  item.checked ? "line-through opacity-75" : ""
                                }
                              >
                                {item.label}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Suggested Schemes Based on Logged-In Profile */}
            <section
              aria-labelledby="profile-suggestions-heading"
              className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    id="profile-suggestions-heading"
                    className="font-headline text-xl font-semibold text-navy"
                  >
                    Suggested Schemes for Your Profile
                  </h2>
                  <p className="text-xs text-gov-text mt-0.5">
                    Personalized recommendations from dataset.csv based on your saved State, Occupation, and Income.
                  </p>
                </div>
              </div>

              {isGuest ? (
                <div className="p-4 rounded bg-gov-light border border-gov-grey flex items-center justify-between gap-4">
                  <span className="text-xs text-gov-text">
                    Sign in and save your Personal Details to unlock profile-based scheme suggestions.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal(
                        "Sign in to save your profile and get personalized scheme suggestions.",
                      )
                    }
                    className="shrink-0 px-3 py-1.5 rounded bg-gov-primary text-on-gov-primary text-xs font-semibold cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              ) : !profile.state.trim() &&
                !profile.occupation.trim() &&
                !profile.annualIncome.trim() ? (
                <p className="text-sm text-gov-text">
                  Fill in your State, Occupation, or Annual Income on the left and save to see personalized scheme suggestions here.
                </p>
              ) : suggestLoading ? (
                <p className="text-sm text-gov-text">Matching schemes to your profile...</p>
              ) : profileSuggestions.length === 0 ? (
                <p className="text-sm text-gov-text">
                  No direct profile matches found. Try updating your occupation keyword or{" "}
                  <Link href="/sahayak" className="text-gov-primary font-semibold hover:underline">
                    ask Sahayak AI →
                  </Link>
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {profileSuggestions.map((match) => (
                    <div
                      key={match.scheme.slug}
                      className="p-4 rounded border border-gov-grey bg-gov-light flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex flex-wrap gap-1 mb-2">
                          {match.match_reasons.map((r) => (
                            <span
                              key={r}
                              className="px-2 py-0.5 rounded bg-success-container text-on-success-container text-[11px] font-medium"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                        <h3 className="font-semibold text-sm text-navy">
                          {match.scheme.name}
                        </h3>
                        <p className="text-xs text-gov-text mt-1 line-clamp-2">
                          {match.scheme.benefits || match.scheme.details}
                        </p>
                      </div>
                      <Link
                        href={`/schemes/${encodeURIComponent(match.scheme.slug)}`}
                        className="text-xs font-semibold text-gov-primary hover:underline"
                      >
                        Check Eligibility &amp; Docs →
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
