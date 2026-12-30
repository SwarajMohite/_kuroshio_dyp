"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { assessReadiness } from "../lib/api";
import type {
  CitizenProfileInput,
  DocumentVaultStatus,
  ExpectedStatus,
  HeldDocumentInput,
  ReadinessResponse,
  RiskLevel,
  SchemeEligibilityResult,
} from "../lib/types";

const RISK_BADGE: Record<RiskLevel, string> = {
  LOW: "bg-success-container text-on-success-container border-light-secondary",
  MEDIUM: "bg-warning-container text-on-warning-container border-warning/50",
  HIGH: "bg-light-error-container text-light-on-error-container border-light-error/50",
  NOT_APPLICABLE: "bg-gov-light text-gov-text border-gov-grey",
};

export function ReadinessPanel({
  selectedSchemeIds,
  profile,
  evaluatedSchemes,
  baseHeldDocuments,
}: {
  selectedSchemeIds: string[];
  profile: CitizenProfileInput;
  evaluatedSchemes: SchemeEligibilityResult[];
  baseHeldDocuments: HeldDocumentInput[];
}) {
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [docOverrides, setDocOverrides] = useState<
    Record<string, HeldDocumentInput>
  >({});
  const [editingDocId, setEditingDocId] = useState<string | null>(null);

  const eligibilityStatusMap = useMemo(() => {
    const map: Record<string, ExpectedStatus> = {};
    for (const s of evaluatedSchemes) {
      map[s.scheme_id] = s.status;
    }
    return map;
  }, [evaluatedSchemes]);

  const effectiveDocs = useMemo(() => {
    const merged = new Map<string, HeldDocumentInput>();
    for (const d of baseHeldDocuments) {
      const key = d.document_id || d.document_name.toLowerCase();
      merged.set(key, d);
    }
    for (const [docId, override] of Object.entries(docOverrides)) {
      merged.set(docId, override);
    }
    return Array.from(merged.values());
  }, [baseHeldDocuments, docOverrides]);

  const selectedKey = selectedSchemeIds.join(",");

  async function recheckReadiness(docsOverride?: HeldDocumentInput[]) {
    if (selectedSchemeIds.length === 0) {
      setReadiness(null);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await assessReadiness({
        scheme_ids: selectedSchemeIds,
        profile,
        eligibility_statuses: eligibilityStatusMap,
        documents_held: docsOverride ?? effectiveDocs,
      });
      setReadiness(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not assess application readiness.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!selectedKey) return;
    let active = true;
    const ids = selectedKey.split(",").filter(Boolean);
    assessReadiness({
      scheme_ids: ids,
      profile,
      eligibility_statuses: eligibilityStatusMap,
      documents_held: effectiveDocs,
    })
      .then((res) => {
        if (active) {
          setReadiness(res);
          setError("");
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [selectedKey, profile, eligibilityStatusMap, effectiveDocs]);

  function updateDocumentRecord(
    docId: string,
    docName: string,
    patch: Partial<HeldDocumentInput>,
  ) {
    const existing = effectiveDocs.find(
      (d) =>
        d.document_id === docId ||
        d.document_name.toLowerCase() === docName.toLowerCase(),
    );
    const updated: HeldDocumentInput = {
      document_id: docId,
      document_name: docName,
      status: existing?.status ?? "uploaded",
      confirmed: existing?.confirmed ?? false,
      expiry_date: existing?.expiry_date ?? null,
      name_on_document: existing?.name_on_document ?? profile.full_name ?? null,
      verified: existing?.verified ?? null,
      extracted_hints: existing?.extracted_hints ?? {},
      notes: existing?.notes ?? null,
      ...patch,
    };
    const nextOverrides = { ...docOverrides, [docId]: updated };
    setDocOverrides(nextOverrides);
    setEditingDocId(null);
  }

  if (selectedSchemeIds.length === 0) return null;

  return (
    <section
      id="readiness-section"
      aria-label="Application Readiness and Risk Assessment"
      className="no-print flex flex-col gap-5 pt-6 border-t-2 border-gov-grey"
    >
      <div className="rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 to-teal-50/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-navy">
            Module 7 — Preparation Assessment (Separate from Eligibility)
          </span>
          <h2 className="font-headline text-xl font-semibold text-navy">
            Application Readiness &amp; Preparation Risk Assessment
          </h2>
          <p className="text-xs text-navy">
            {readiness?.disclaimer ??
              "Preparation readiness assessment only — NOT government eligibility or a statistical rejection probability."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <a
            href="#roadmap-section"
            className="px-3 py-2 rounded-xl border border-slate-200/90 bg-white text-xs font-semibold text-navy hover:border-gov-primary"
          >
            Return to Document Roadmap
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={() => void recheckReadiness()}
            className="px-4 py-2 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy ? "Checking..." : "Recheck Readiness"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded border border-light-error bg-light-error-container p-3 text-xs text-light-on-error-container"
        >
          {error}
        </div>
      )}

      {readiness && (
        <>
          {/* A. OVERALL READINESS */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
              <div className="text-2xl font-bold text-navy">
                {readiness.summary.total_selected_schemes}
              </div>
              <div className="text-xs text-gov-text">Selected Schemes</div>
            </div>
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
              <div className="text-2xl font-bold text-navy">
                {readiness.summary.total_applicable_mandatory_documents}
              </div>
              <div className="text-xs text-gov-text">Applicable Mandatory Docs</div>
            </div>
            <div className="rounded border border-light-secondary/50 bg-success-container/50 p-4">
              <div className="text-2xl font-bold text-on-success-container">
                {readiness.summary.ready_mandatory_documents}
              </div>
              <div className="text-xs text-on-success-container">Ready &amp; Verified</div>
            </div>
            <div className="rounded border border-light-error/40 bg-light-error-container/50 p-4">
              <div className="text-2xl font-bold text-light-on-error-container">
                {readiness.summary.missing_documents}
              </div>
              <div className="text-xs text-light-on-error-container">Missing Docs</div>
            </div>
            <div className="rounded border border-warning/40 bg-warning-container/60 p-4">
              <div className="text-2xl font-bold text-on-warning-container">
                {readiness.summary.documents_needing_attention}
              </div>
              <div className="text-xs text-on-warning-container">Needs Attention</div>
            </div>
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
              <div className="text-lg font-bold text-navy">
                {readiness.summary.overall_readiness_score !== null
                  ? `${readiness.summary.overall_readiness_score}%`
                  : "N/A"}
              </div>
              <span
                className={`mt-1 inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${RISK_BADGE[readiness.summary.overall_risk_level]}`}
              >
                {readiness.summary.overall_risk_level} RISK
              </span>
            </div>
          </div>

          {/* D. BLOCKER SECTION */}
          {readiness.blockers.length > 0 && (
            <div className="rounded border border-light-error/50 bg-light-error-container/20 p-4 flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-light-on-error-container">
                Preparation Blockers ({readiness.blockers.length})
              </h3>
              <ul className="flex flex-col gap-2">
                {readiness.blockers.map((b, idx) => (
                  <li
                    key={`${b.document_id}-${b.reason_code}-${idx}`}
                    className="rounded bg-light-surface border border-gov-grey p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono px-1.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-[10px] font-semibold text-navy">
                          {b.reason_code}
                        </span>
                        <strong className="text-navy">{b.document_name}</strong>
                      </div>
                      <span className="text-gov-text">{b.message}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-gov-primary shrink-0">
                      {b.recommended_action}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* B & C. SCHEME-WISE READINESS CARDS & DOCUMENT VALIDATION DETAILS */}
          <div className="flex flex-col gap-4">
            {readiness.schemes.map((scheme) => (
              <article
                key={scheme.scheme_id}
                className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gov-grey pb-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded border text-xs font-semibold ${RISK_BADGE[scheme.risk_level]}`}
                      >
                        {scheme.risk_level} Preparation Risk
                      </span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-navy">
                        Eligibility: {scheme.eligibility_status.replace("_", " ")}
                      </span>
                    </div>
                    <h3 className="font-headline text-lg font-semibold text-navy mt-1">
                      {scheme.scheme_name}
                    </h3>
                  </div>

                  <div className="text-right">
                    <div className="text-2xl font-bold text-navy">
                      {scheme.readiness_score !== null
                        ? `${scheme.readiness_score}%`
                        : "N/A"}
                    </div>
                    <div className="text-[11px] text-gov-text">
                      {scheme.ready_mandatory_documents} /{" "}
                      {scheme.total_mandatory_documents} mandatory docs ready
                    </div>
                  </div>
                </div>

                <div className="rounded bg-gov-light/60 border border-gov-grey p-3 text-xs text-navy flex flex-col gap-1">
                  <strong>{scheme.risk_explanation}</strong>
                  <span className="text-gov-text">
                    Score formula: <code>{scheme.score_formula}</code>
                  </span>
                </div>

                {/* Document Validation Details */}
                <div className="flex flex-col gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-navy">
                    Document Validation Results ({scheme.document_details.length})
                  </h4>
                  <div className="flex flex-col gap-2.5">
                    {scheme.document_details.map((doc) => {
                      const isEditing =
                        editingDocId === `${scheme.scheme_id}:${doc.document_id}`;
                      return (
                        <div
                          key={`${scheme.scheme_id}-${doc.document_id}`}
                          className="rounded border border-gov-grey p-3.5 flex flex-col gap-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-col gap-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-navy">
                                  {doc.document_name}
                                </span>
                                <span className="px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-navy capitalize">
                                  {doc.requirement_type}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-gov-sky/20 text-[11px] font-medium text-navy">
                                  Status: {doc.current_status}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                    doc.validation_status === "passed"
                                      ? "bg-success-container text-on-success-container border-light-secondary"
                                      : doc.validation_status === "failed"
                                        ? "bg-light-error-container text-light-on-error-container border-light-error/40"
                                        : "bg-warning-container text-on-warning-container border-warning/40"
                                  }`}
                                >
                                  {doc.validation_status.replace("_", " ")}
                                </span>
                              </div>
                              <p className="text-xs text-gov-text">{doc.reason}</p>
                              <div className="flex flex-wrap gap-3 text-[11px] text-gov-text">
                                <span>Presence: {doc.checks.presence}</span>
                                <span>Verification: {doc.checks.verification}</span>
                                <span>Expiry: {doc.checks.expiry}</span>
                                <span>
                                  Name Check: {doc.checks.name_consistency}
                                  {doc.checks.name_similarity_score !== null
                                    ? ` (${doc.checks.name_similarity_score}%)`
                                    : ""}
                                </span>
                              </div>
                            </div>

                            {/* E. WORKING ACTIONS */}
                            <div className="flex flex-wrap gap-1.5 shrink-0">
                              <Link
                                href="/profile#vault-heading"
                                className="px-2.5 py-1 rounded-xl border border-slate-200/90 bg-white text-[11px] font-semibold text-navy hover:border-gov-primary"
                              >
                                Upload in Vault
                              </Link>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingDocId(
                                    isEditing
                                      ? null
                                      : `${scheme.scheme_id}:${doc.document_id}`,
                                  )
                                }
                                className="px-2.5 py-1 rounded border border-gov-primary bg-gov-light text-[11px] font-semibold text-gov-primary hover:bg-gov-primary hover:text-on-gov-primary cursor-pointer"
                              >
                                {doc.reason_codes.includes("EXPIRED_DOCUMENT")
                                  ? "Replace Expired"
                                  : doc.reason_codes.includes("DOCUMENT_NAME_MISMATCH")
                                    ? "Resolve Mismatch"
                                    : "Review / Update"}
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <div className="rounded bg-gov-light p-3 flex flex-wrap items-center gap-2 border border-gov-grey">
                              <span className="text-xs font-semibold text-navy">
                                Update document status for readiness recheck:
                              </span>
                              {(
                                [
                                  { label: "Mark Verified", status: "verified", verified: true },
                                  { label: "Mark Uploaded (Unverified)", status: "uploaded", verified: false },
                                  { label: "Mark Needs Correction", status: "needs_correction", verified: false },
                                ] as Array<{
                                  label: string;
                                  status: DocumentVaultStatus;
                                  verified: boolean;
                                }>
                              ).map((opt) => (
                                <button
                                  key={opt.status}
                                  type="button"
                                  onClick={() =>
                                    updateDocumentRecord(
                                      doc.document_id,
                                      doc.document_name,
                                      {
                                        status: opt.status,
                                        verified: opt.verified,
                                        confirmed: opt.verified,
                                        expiry_date: null,
                                        name_on_document: profile.full_name ?? null,
                                      },
                                    )
                                  }
                                  className="px-2.5 py-1 rounded bg-light-surface border border-gov-primary text-xs font-semibold text-navy hover:bg-gov-primary hover:text-on-gov-primary cursor-pointer"
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
