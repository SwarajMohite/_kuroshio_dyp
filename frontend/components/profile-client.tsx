"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { fetchScheme, scanDocumentOcr, sendSmsAlert, suggestSchemes } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import {
  CHECKLIST_KEY,
  DOCUMENTS_KEY,
  EMPTY_CHECKLISTS,
  EMPTY_DOCUMENTS,
  EMPTY_PROFILE,
  EMPTY_SAVED_AI,
  EMPTY_SAVED_SCHEMES,
  PROFILE_KEY,
  SAVED_AI_KEY,
  SAVED_KEY,
  setChecklists,
  setDocuments,
  setProfile,
  setSavedAiResponses,
  setSavedSchemes,
  type CitizenDocument,
} from "../lib/storage";
import type { Scheme, SuggestMatch } from "../lib/types";
import { useStoredValue } from "../lib/use-stored-value";
import { useVoice } from "../lib/use-voice";
import { syncWorkspaceValue } from "../lib/supabase-workspace";
import {
  getDocumentDownloadUrl,
  removeDocumentFile,
  uploadDocumentFile,
} from "../lib/supabase-documents";

export function ProfileClient() {
  const { user, isGuest, openAuthModal, signOut, showToast } = useAuth();
  const { speak, stopSpeaking, speaking } = useVoice();
  const profile = useStoredValue(PROFILE_KEY, EMPTY_PROFILE);
  const documents = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);
  const checklists = useStoredValue(CHECKLIST_KEY, EMPTY_CHECKLISTS);
  const savedSlugs = useStoredValue(SAVED_KEY, EMPTY_SAVED_SCHEMES);
  const savedAi = useStoredValue(SAVED_AI_KEY, EMPTY_SAVED_AI);

  const [savedSchemes, setSavedSchemesList] = useState<Scheme[]>([]);
  const [profileSuggestions, setProfileSuggestions] = useState<SuggestMatch[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [documentName, setDocumentName] = useState("");
  const [documentStatus, setDocumentStatus] =
    useState<CitizenDocument["status"]>("Have it");
  const [documentUploadConsent, setDocumentUploadConsent] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [smsBusy, setSmsBusy] = useState(false);
  const hasSavedPhone = Boolean(!isGuest && profile.phone && profile.phone.trim().length >= 10);

  async function handleSendSms(
    title: string,
    items: string[],
    messageType: "checklist" | "schemes",
  ) {
    if (!hasSavedPhone || !profile.phone) return;
    setSmsBusy(true);
    try {
      const res = await sendSmsAlert({
        phone: profile.phone,
        title,
        items,
        message_type: messageType,
      });
      showToast(`SMS sent to ${res.phone}: ${res.sms_preview}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not send SMS alert.");
    } finally {
      setSmsBusy(false);
    }
  }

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

  useEffect(() => {
    if (isGuest) return;
    const hasCriteria =
      profile.state.trim() ||
      profile.occupation.trim() ||
      profile.annualIncome.trim() ||
      documents.length > 0;
    if (!hasCriteria) return;

    let active = true;
    suggestSchemes({
      state: profile.state,
      occupation: profile.occupation,
      income: profile.annualIncome,
      documents: documents.map((d) => d.name),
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
  }, [isGuest, profile.state, profile.occupation, profile.annualIncome, documents]);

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
    const name = documentName.trim();
    if (!name) return;
    const next: CitizenDocument[] = [
      { id: crypto.randomUUID(), name, status: documentStatus },
      ...documents,
    ];
    setDocuments(next);
    setDocumentName("");
    const result = await syncWorkspaceValue("documents", next);
    showToast(result.message);
  }

  async function handleOcrUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (isGuest) {
      openAuthModal("Sign in or create an account to scan and save documents.");
      return;
    }
    if (!documentUploadConsent) {
      showToast("Confirm the private-storage and OCR notice before uploading.");
      return;
    }

    setOcrBusy(true);
    let storagePath: string | undefined;
    try {
      const storedFile = await uploadDocumentFile(file);
      storagePath = storedFile.storagePath;
      const documentId = crypto.randomUUID();
      const uploadedDocument: CitizenDocument = {
        id: documentId,
        name: file.name,
        status: "Have it",
        summary: "File uploaded securely to your private vault.",
        storagePath: storedFile.storagePath,
        contentType: storedFile.contentType,
        sizeBytes: storedFile.sizeBytes,
        consentedAt: new Date().toISOString(),
      };
      const uploadedDocuments = [uploadedDocument, ...documents];
      setDocuments(uploadedDocuments);
      const initialSync = await syncWorkspaceValue("documents", uploadedDocuments);
      if (!initialSync.synced) {
        setDocuments(documents);
        try {
          await removeDocumentFile(storedFile.storagePath);
        } catch (cleanupError) {
          showToast(
            `${initialSync.message} The uploaded file could not be removed: ${
              cleanupError instanceof Error ? cleanupError.message : "unknown storage error"
            }`,
          );
          return;
        }
        showToast(initialSync.message);
        return;
      }

      let res: Awaited<ReturnType<typeof scanDocumentOcr>>;
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(new Error("Could not read file."));
          reader.readAsDataURL(file);
        });

        res = await scanDocumentOcr({
          filename: file.name,
          mime_type: file.type,
          data_base64: dataUrl,
        });
      } catch (error) {
        const ocrFailedDocument: CitizenDocument = {
          ...uploadedDocument,
          summary: "Uploaded securely; OCR did not complete.",
        };
        const ocrFailedDocuments = [ocrFailedDocument, ...documents];
        setDocuments(ocrFailedDocuments);
        const fallbackSync = await syncWorkspaceValue("documents", ocrFailedDocuments);
        showToast(
          `The file is saved in your private vault, but OCR could not complete: ${
            error instanceof Error ? error.message : "Unknown OCR error."
          } ${fallbackSync.message}`,
        );
        return;
      }

      const scannedDocument: CitizenDocument = {
        ...uploadedDocument,
        name: res.document_name,
        summary: res.summary,
      };
      const nextDocs = [scannedDocument, ...documents];
      setDocuments(nextDocs);
      const documentSync = await syncWorkspaceValue("documents", nextDocs);
      if (!documentSync.synced) {
        setDocuments(uploadedDocuments);
        showToast(
          `The file is saved in your private vault, but OCR details could not sync: ${documentSync.message}`,
        );
        return;
      }
      // Enrich blank profile fields if OCR detected non-sensitive hints
      const hints = res.extracted_hints || {};
      if (
        (!profile.state && hints.state) ||
        (!profile.occupation && hints.occupation) ||
        (!profile.annualIncome && hints.income)
      ) {
        const updatedProfile = {
          ...profile,
          state: profile.state || hints.state || "",
          occupation: profile.occupation || hints.occupation || "",
          annualIncome: profile.annualIncome || hints.income || "",
        };
        setProfile(updatedProfile);
        const profileSync = await syncWorkspaceValue("profile", updatedProfile);
        if (profileSync.persistence !== "database") {
          showToast(profileSync.message);
          return;
        }
      }

      showToast(
        documentSync.persistence === "database"
          ? `OCR detected: ${res.document_name}. ${documentSync.message}`
          : documentSync.message,
      );
    } catch (err) {
      if (storagePath) {
        showToast(
          `The file was uploaded, but its details could not be saved: ${
            err instanceof Error ? err.message : "Unknown error."
          }`,
        );
        return;
      }
      showToast(
        err instanceof Error ? err.message : "Could not scan document.",
      );
    } finally {
      setOcrBusy(false);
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
    const result = await syncWorkspaceValue("documents", next);
    if (result.persistence !== "database") showToast(result.message);
  }

  async function removeDocument(id: string) {
    if (isGuest) return;
    const removedDocument = documents.find((doc) => doc.id === id);
    if (!removedDocument) return;
    const next = documents.filter((doc) => doc.id !== id);
    setDocuments(next);
    const result = await syncWorkspaceValue("documents", next);
    if (!result.synced) {
      setDocuments(documents);
      showToast(result.message);
      return;
    }

    if (removedDocument.storagePath) {
      try {
        await removeDocumentFile(removedDocument.storagePath);
      } catch (error) {
        setDocuments(documents);
        const rollback = await syncWorkspaceValue("documents", documents);
        showToast(
          rollback.synced
            ? `Could not delete the stored file; the vault item was restored. ${
                error instanceof Error ? error.message : "Unknown storage error."
              } ${rollback.message}`
            : `Could not delete the stored file or restore its vault entry. ${rollback.message}`,
        );
        return;
      }
    }
    showToast(result.message);
  }

  async function openStoredDocument(storagePath: string) {
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      showToast("Allow pop-ups to open this private document.");
      return;
    }
    tab.opener = null;
    try {
      const url = await getDocumentDownloadUrl(storagePath);
      tab.location.replace(url);
    } catch (error) {
      tab.close();
      showToast(
        error instanceof Error ? error.message : "Could not open the stored document.",
      );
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
    const result = await syncWorkspaceValue("checklists", next);
    if (result.persistence !== "database") showToast(result.message);
  }

  async function removeSavedScheme(slug: string) {
    const next = savedSlugs.filter((s) => s !== slug);
    setSavedSchemes(next);
    const result = await syncWorkspaceValue("savedSchemes", next);
    showToast(result.message);
  }

  async function removeSavedAi(id: string) {
    const next = savedAi.filter((item) => item.id !== id);
    setSavedAiResponses(next);
    const result = await syncWorkspaceValue("savedResponses", next);
    showToast(result.message);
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
            <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold text-navy">
              Citizen Profile &amp; Document Vault
            </h1>
            <p className="text-sm text-gov-text mt-1 max-w-[720px]">
              Manage your personal details, scanned documents, saved schemes, AI answers, and checklists.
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

        {/* Guest Mode Banner */}
        {isGuest && (
          <div           className="bg-gov-sky/40 border border-gov-primary rounded p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-2xl text-navy mt-0.5" aria-hidden="true">
                lock_open
              </span>
              <div>
                <strong className="text-navy block">
                  You are currently browsing in Guest Mode
                </strong>
                <p className="text-sm text-navy/90">
                  Your saved schemes, AI answers, and checklists are ready below. Sign in or create a free account to save personal details, scan documents with OCR, and get personalized scheme suggestions.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                openAuthModal(
                  "Create an account or sign in to save personal info, scan documents with OCR, and unlock personalized scheme suggestions.",
                )
              }
              className="shrink-0 px-5 py-2.5 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer"
            >
              Sign In / Create Account
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Personal Details (5 cols) */}
          <section
            aria-labelledby="profile-details-heading"
            className="lg:col-span-5 bg-light-surface border border-gov-grey rounded p-4 sm:p-6 flex flex-col gap-4"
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
                  Used to suggest matching government schemes
                </p>
              </div>
            </div>

            {isGuest ? (
              <div className="p-5 rounded bg-gov-light border border-gov-grey flex flex-col items-start gap-3">
                <div className="flex items-center gap-2 text-navy font-semibold text-sm">
                  <span className="material-symbols-outlined text-lg text-gov-primary" aria-hidden="true">
                    lock
                  </span>
                  <span>Sign in required to save personal info</span>
                </div>
                <p className="text-xs text-gov-text">
                  Create a free account or sign in to save your state, occupation, and income for personalized scheme recommendations.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    openAuthModal(
                      "Sign in or create an account to save your personal details.",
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
                <div>
                  <label
                    htmlFor="prof-phone"
                    className="block text-sm font-semibold text-navy mb-1"
                  >
                    Mobile Number (for SMS Alerts)
                  </label>
                  <input
                    id="prof-phone"
                    type="tel"
                    value={profile.phone ?? ""}
                    onChange={(e) =>
                      setProfile({ ...profile, phone: e.target.value })
                    }
                    placeholder="e.g. 9876543210"
                    className="w-full h-11 px-3 rounded bg-light-surface border border-input-border text-gov-text text-sm focus:outline-none focus:border-gov-primary"
                  />
                  <span className="text-[11px] text-gov-text mt-1 block">
                    Save your mobile number to receive saved scheme &amp; checklist SMS alerts.
                  </span>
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

          {/* Right: Document Vault (OCR) + Saved Items + Suggestions (7 cols) */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            {/* My Documents Vault */}
            <section
              aria-labelledby="vault-heading"
              className="bg-light-surface border border-gov-grey rounded p-4 sm:p-6 flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2
                    id="vault-heading"
                    className="font-headline text-xl font-semibold text-navy"
                  >
                    My Documents Vault
                  </h2>
                  <p className="text-xs text-gov-text mt-0.5">
                    Scan documents with OCR or add them manually to auto-check scheme checklists and improve suggestions.
                  </p>
                </div>
                {!isGuest && (
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-navy text-on-navy hover:bg-gov-primary text-xs font-semibold cursor-pointer">
                    <span className="material-symbols-outlined text-base" aria-hidden="true">
                      document_scanner
                    </span>
                    <span>{ocrBusy ? "Scanning..." : "Scan Document (OCR)"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      disabled={ocrBusy || !documentUploadConsent}
                      onChange={(e) => void handleOcrUpload(e)}
                      className="sr-only"
                    />
                  </label>
                )}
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
                        Sign in to scan documents with OCR, store your document list, and auto-check them on scheme pages.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal(
                        "Sign in or create an account to use Document OCR and your Vault.",
                      )
                    }
                    className="shrink-0 px-4 py-2 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-xs font-semibold cursor-pointer"
                  >
                    Sign In to Unlock Vault
                  </button>
                </div>
              ) : (
                <>
                  <label className="flex items-start gap-2 rounded border border-gov-grey bg-gov-light p-3 text-xs text-gov-text">
                    <input
                      type="checkbox"
                      checked={documentUploadConsent}
                      onChange={(event) =>
                        setDocumentUploadConsent(event.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>
                      I agree to store this file in my private Supabase vault and send it
                      to the configured OCR service. Use demo or redacted documents only;
                      do not upload real Aadhaar, bank, or other sensitive records.
                      PDF, JPG, and PNG files up to 8 MB are supported.
                    </span>
                  </label>
                  <label                   className="p-3 sm:p-4 rounded border-2 border-dashed border-gov-primary bg-gov-sky/15 hover:bg-gov-sky/25 flex items-center justify-between gap-3 sm:gap-4 cursor-pointer transition-colors">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded bg-gov-primary text-on-gov-primary flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-xl" aria-hidden="true">
                          document_scanner
                        </span>
                      </span>
                      <div>
                        <span className="block text-sm font-semibold text-navy">
                          {ocrBusy
                            ? "Scanning your document with AI..."
                            : "Tap here to Scan or Upload Document (Photo / PDF)"}
                        </span>
                        <span className="text-xs text-gov-text">
                          Auto-detects document name &amp; helps suggest matching schemes
                        </span>
                      </div>
                    </div>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      disabled={ocrBusy || !documentUploadConsent}
                      onChange={(e) => void handleOcrUpload(e)}
                      className="sr-only"
                    />
                  </label>

                  <form
                    onSubmit={handleAddDocument}
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="text"
                      value={documentName}
                      onChange={(e) => setDocumentName(e.target.value)}
                      placeholder="Or type document name (e.g. Income Certificate)"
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
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1 h-10 px-4 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-sm font-semibold cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden="true">
                        add
                      </span>
                      <span>Add</span>
                    </button>
                  </form>

                  {documents.length === 0 ? (
                    <p className="text-sm text-gov-text py-2">
                      No documents added yet. Scan a document with OCR or add one manually above.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3.5 rounded border border-gov-grey bg-light-surface flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="material-symbols-outlined text-xl text-gov-blue" aria-hidden="true">
                              description
                            </span>
                            <div>
                              <span className="block min-w-0 break-words font-medium text-sm text-navy">
                                {doc.name}
                              </span>
                              {doc.summary && (
                                <span className="break-words text-xs text-gov-text">
                                  {doc.summary}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex w-full items-center justify-end gap-2 sm:w-auto sm:shrink-0">
                            {doc.storagePath && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (doc.storagePath) {
                                    void openStoredDocument(doc.storagePath);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-gov-primary hover:bg-gov-light"
                              >
                                <span className="material-symbols-outlined text-sm" aria-hidden="true">
                                  open_in_new
                                </span>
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

            {/* Saved Schemes, Checklists & AI Responses */}
            <section
              id="saved"
              aria-labelledby="saved-heading"
              className="bg-light-surface border border-gov-grey rounded p-4 sm:p-6 flex flex-col gap-5"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2
                  id="saved-heading"
                  className="font-headline text-xl font-semibold text-navy"
                >
                  Saved Schemes, Checklists &amp; AI Notes
                </h2>
                <span className="text-xs font-medium text-gov-text">
                  {savedSchemes.length} schemes • {checklists.length} checklists • {savedAi.length} notes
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
                        <div className="flex flex-wrap items-center justify-between gap-2">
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
                          {s.level} Scheme
                        </p>
                      </div>
                      <Link
                        href={`/schemes/${encodeURIComponent(s.slug)}`}
                        className="text-xs font-semibold text-gov-primary hover:underline"
                      >
                        Open Scheme &amp; Checklist →
                      </Link>
                    </div>
                  ))}
                </div>
              )}

              {/* Saved Checklists */}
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
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link
                            href={`/schemes/${encodeURIComponent(cl.schemeSlug)}#checklist`}
                            className="min-w-0 flex-1 break-words font-semibold text-sm text-navy hover:text-gov-primary hover:underline"
                          >
                            {cl.schemeName}
                          </Link>
                          <div className="flex items-center gap-2 shrink-0">
                            {hasSavedPhone && (
                              <button
                                type="button"
                                disabled={smsBusy}
                                onClick={() =>
                                  void handleSendSms(
                                    cl.schemeName,
                                    cl.items
                                      .filter((i) => !i.checked)
                                      .map((i) => i.label),
                                    "checklist",
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                              >
                                <span className="material-symbols-outlined text-xs" aria-hidden="true">
                                  sms
                                </span>
                                <span>SMS Checklist</span>
                              </button>
                            )}
                            <span className="px-2 py-0.5 rounded bg-light-surface border border-gov-grey text-xs font-medium text-navy">
                              {readyCount} / {cl.items.length} ready
                            </span>
                          </div>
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

              {/* Saved AI Responses */}
              {savedAi.length > 0 && (
                <div className="pt-4 border-t border-gov-grey flex flex-col gap-3">
                  <h3 className="text-sm font-semibold text-navy">
                    Saved Sahayak AI Answers
                  </h3>
                  {savedAi.map((item) => (
                    <div
                      key={item.id}
                      className="p-4 rounded border border-gov-grey bg-gov-light flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <strong className="text-xs text-navy">
                          {item.question}
                        </strong>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              speaking ? stopSpeaking() : speak(item.answer)
                            }
                            className="text-xs text-gov-primary hover:underline cursor-pointer"
                          >
                            {speaking ? "Stop" : "Listen"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeSavedAi(item.id)}
                            className="text-xs text-gov-text hover:text-light-error cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-gov-text whitespace-pre-line line-clamp-4">
                        {item.answer}
                      </p>
                      {item.officialUrl && (
                        <a
                          href={item.officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-gov-primary hover:underline"
                        >
                          Official Portal ↗
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Suggested Schemes Based on Logged-In Profile & Vault */}
            <section
              aria-labelledby="profile-suggestions-heading"
              className="bg-light-surface border border-gov-grey rounded p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2
                    id="profile-suggestions-heading"
                    className="font-headline text-xl font-semibold text-navy"
                  >
                    Suggested Schemes for Your Profile
                  </h2>
                  <p className="text-xs text-gov-text mt-0.5">
                    Personalized recommendations based on your saved Personal Details and Document Vault.
                  </p>
                </div>
                {hasSavedPhone && profileSuggestions.length > 0 && (
                  <button
                    type="button"
                    disabled={smsBusy}
                    onClick={() =>
                      void handleSendSms(
                        "Eligible Schemes",
                        profileSuggestions.map((m) => m.scheme.name),
                        "schemes",
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-gov-primary text-on-gov-primary hover:bg-navy text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-sm" aria-hidden="true">
                      sms
                    </span>
                    <span>Send Matches via SMS</span>
                  </button>
                )}
              </div>

              {isGuest ? (
                <div className="p-4 rounded bg-gov-light border border-gov-grey flex items-center justify-between gap-4">
                  <span className="text-xs text-gov-text">
                    Sign in and save your Personal Details or scan documents to unlock personalized scheme suggestions.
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
                !profile.annualIncome.trim() &&
                documents.length === 0 ? (
                <p className="text-sm text-gov-text">
                  Fill in your State, Occupation, Annual Income, or scan a document in your Vault to see personalized scheme suggestions here.
                </p>
              ) : suggestLoading ? (
                <p className="text-sm text-gov-text">Matching schemes to your profile...</p>
              ) : profileSuggestions.length === 0 ? (
                <p className="text-sm text-gov-text">
                  No direct profile matches found. Try updating your occupation or{" "}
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
