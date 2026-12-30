"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchDocumentRoadmap } from "../lib/api";
import {
  DOCUMENTS_KEY,
  EMPTY_DOCUMENTS,
  EMPTY_ROADMAP_PROGRESS,
  ROADMAP_PROGRESS_KEY,
  setRoadmapProgress,
} from "../lib/storage";
import { syncWorkspaceValue } from "../lib/supabase-workspace";
import { useStoredValue } from "../lib/use-stored-value";
import { ReadinessPanel } from "./readiness-panel";
import type {
  CitizenProfileInput,
  HeldDocumentInput,
  PersonaDocumentHeld,
  RoadmapDocumentItem,
  RoadmapResponse,
  RoadmapTask,
  SchemeEligibilityResult,
  TaskStatus,
} from "../lib/types";

const TASK_STATUS_LABEL: Record<TaskStatus, { label: string; className: string }> = {
  completed: {
    label: "Completed / Ready",
    className: "bg-success-container text-on-success-container border-light-secondary",
  },
  available: {
    label: "Ready to Obtain",
    className: "bg-gov-sky/35 text-navy border-gov-primary/40",
  },
  in_progress: {
    label: "In Progress",
    className: "bg-gov-light text-navy border-gov-primary/40",
  },
  needs_review: {
    label: "Needs Confirmation / Review",
    className: "bg-warning-container text-on-warning-container border-warning/40",
  },
  blocked: {
    label: "Blocked by Prerequisite",
    className: "bg-light-error-container text-light-on-error-container border-light-error/40",
  },
};

function mapVaultAndPersonaDocs(
  vaultDocs: ReturnType<typeof useStoredValue<typeof EMPTY_DOCUMENTS>>,
  personaDocs: PersonaDocumentHeld[],
): HeldDocumentInput[] {
  if (personaDocs.length > 0) {
    return personaDocs.map((d) => ({
      document_id: d.id,
      document_name: d.name,
      status: d.confirmed ? "held" : "uploaded",
      confirmed: d.confirmed,
      expiry_date: d.expires,
      name_on_document: d.name_on_document,
      notes: d.note,
    }));
  }

  return vaultDocs.map((d) => ({
    document_id: d.document_id ?? null,
    document_name: d.name,
    status:
      d.vault_status ??
      (d.status === "Have it" ? (d.summary?.toLowerCase().includes("ocr") ? "uploaded" : "held") : "missing"),
    confirmed: d.verified === true || (d.status === "Have it" && !d.summary?.toLowerCase().includes("ocr")),
    uploaded_at: d.uploaded_at ?? null,
    expiry_date: d.expiry_date ?? null,
    associated_schemes: d.associated_schemes ?? [],
    notes: d.notes ?? d.summary ?? null,
  }));
}

export function RoadmapPanel({
  profile,
  evaluatedSchemes,
  personaDocuments,
}: {
  profile: CitizenProfileInput;
  evaluatedSchemes: SchemeEligibilityResult[];
  personaDocuments: PersonaDocumentHeld[];
}) {
  const vaultDocs = useStoredValue(DOCUMENTS_KEY, EMPTY_DOCUMENTS);
  const progress = useStoredValue(ROADMAP_PROGRESS_KEY, EMPTY_ROADMAP_PROGRESS);

  const defaultSelectedIds = useMemo(() => {
    const eligible = evaluatedSchemes
      .filter((s) => s.applicable && s.status === "likely_eligible")
      .map((s) => s.scheme_id);
    if (eligible.length > 0) return eligible;
    return evaluatedSchemes
      .filter((s) => s.applicable && s.status !== "not_eligible")
      .slice(0, 2)
      .map((s) => s.scheme_id);
  }, [evaluatedSchemes]);

  const [manualSelectedIds, setManualSelectedIds] = useState<string[] | null>(null);
  const selectedSchemeIds = manualSelectedIds ?? defaultSelectedIds;
  const [roadmap, setRoadmap] = useState<RoadmapResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activeDocDetail, setActiveDocDetail] =
    useState<RoadmapDocumentItem | null>(null);

  const heldDocumentsPayload = useMemo(
    () => mapVaultAndPersonaDocs(vaultDocs, personaDocuments),
    [vaultDocs, personaDocuments],
  );

  const selectedKey = selectedSchemeIds.join(",");

  async function generateRoadmap(
    schemeIdsOverride?: string[],
    statusOverrides?: Record<string, TaskStatus>,
  ) {
    const ids = schemeIdsOverride ?? selectedSchemeIds;
    if (ids.length === 0) {
      setError("Select at least one scheme to build your document roadmap.");
      setRoadmap(null);
      return;
    }

    setBusy(true);
    setError("");
    try {
      const res = await fetchDocumentRoadmap({
        scheme_ids: ids,
        profile,
        documents_held: heldDocumentsPayload,
        task_status_overrides: statusOverrides ?? progress.statuses,
      });
      setRoadmap(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not build document roadmap.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!selectedKey) return;
    let active = true;
    const ids = selectedKey.split(",").filter(Boolean);
    fetchDocumentRoadmap({
      scheme_ids: ids,
      profile,
      documents_held: heldDocumentsPayload,
      task_status_overrides: progress.statuses,
    })
      .then((res) => {
        if (active) {
          setRoadmap(res);
          setError("");
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [selectedKey, profile, heldDocumentsPayload, progress.statuses]);

  function toggleSchemeSelection(schemeId: string) {
    const next = selectedSchemeIds.includes(schemeId)
      ? selectedSchemeIds.filter((id) => id !== schemeId)
      : [...selectedSchemeIds, schemeId];
    setManualSelectedIds(next);
  }

  async function handleTaskStatusChange(docId: string, nextStatus: TaskStatus) {
    const nextProgress = {
      ...progress,
      statuses: {
        ...progress.statuses,
        [docId]: nextStatus,
      },
    };
    setRoadmapProgress(nextProgress);
    void syncWorkspaceValue("roadmapProgress", nextProgress);
    await generateRoadmap(selectedSchemeIds, nextProgress.statuses);
  }

  function handleNoteChange(docId: string, note: string) {
    const nextProgress = {
      ...progress,
      notes: {
        ...progress.notes,
        [docId]: note,
      },
    };
    setRoadmapProgress(nextProgress);
    void syncWorkspaceValue("roadmapProgress", nextProgress);
  }

  const taskByDocId = useMemo(() => {
    const map = new Map<string, RoadmapTask>();
    for (const t of roadmap?.tasks ?? []) {
      map.set(t.document_id, t);
    }
    return map;
  }, [roadmap]);

  const docById = useMemo(() => {
    const map = new Map<string, RoadmapDocumentItem>();
    for (const d of roadmap?.documents ?? []) {
      map.set(d.document_id, d);
    }
    return map;
  }, [roadmap]);

  const generatedDate = new Date().toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return (
    <section
      id="roadmap-section"
      aria-label="Personalized Document Dependency Roadmap"
      className="flex flex-col gap-6 pt-4 border-t-2 border-gov-grey"
    >
      {/* Interactive Roadmap Controls (Hidden when printing) */}
      <div className="no-print rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-headline text-xl font-semibold text-navy">
              Personalized Document Acquisition Roadmap
            </h2>
            <p className="text-xs text-gov-text mt-0.5">
              Select the schemes you want to prepare for—even if other schemes still need clarification. Sevarth orders prerequisites using verified scheme rules and checks your Document Vault.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || selectedSchemeIds.length === 0}
              onClick={() => void generateRoadmap()}
              className="px-3.5 py-2 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {busy ? "Updating..." : "Refresh Roadmap"}
            </button>
            {roadmap && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-gov-primary hover:border-gov-primary hover:bg-gov-sky/40 transition-colors text-xs font-semibold cursor-pointer"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  print
                </span>
                <span>Print Checklist</span>
              </button>
            )}
          </div>
        </div>

        {/* Scheme Selector */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-navy">
            Schemes Included in Document Preparation:
          </span>
          <div className="flex flex-wrap gap-2">
            {evaluatedSchemes
              .filter((s) => s.applicable)
              .map((s) => {
                const checked = selectedSchemeIds.includes(s.scheme_id);
                return (
                  <label
                    key={s.scheme_id}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                      checked
                        ? "border-gov-primary bg-gov-sky/25 text-navy font-semibold"
                        : "border-gov-grey bg-gov-light/50 text-gov-text"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSchemeSelection(s.scheme_id)}
                      className="rounded border-input-border text-gov-primary"
                    />
                    <span>{s.scheme_name}</span>
                  </label>
                );
              })}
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
      </div>

      {roadmap && (
        <>
          {/* A. DOCUMENT READINESS SUMMARY (screen view) */}
          <div className="no-print grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
              <div className="text-2xl font-bold text-navy">
                {roadmap.summary.total_required_documents}
              </div>
              <div className="text-xs text-gov-text">Total Required Docs</div>
            </div>
            <div className="rounded border border-light-secondary/50 bg-success-container/50 p-4">
              <div className="text-2xl font-bold text-on-success-container">
                {roadmap.summary.completed_documents}
              </div>
              <div className="text-xs text-on-success-container">
                Already Held / Ready
              </div>
            </div>
            <div className="rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 to-teal-50/60 p-4">
              <div className="text-2xl font-bold text-navy">
                {roadmap.summary.missing_documents}
              </div>
              <div className="text-xs text-navy">Missing / To Obtain</div>
            </div>
            <div className="rounded border border-warning/40 bg-warning-container/60 p-4">
              <div className="text-2xl font-bold text-on-warning-container">
                {roadmap.summary.needs_review_documents}
              </div>
              <div className="text-xs text-on-warning-container">
                Needs Confirmation / Review
              </div>
            </div>
            <div className="rounded border border-light-error/40 bg-light-error-container/60 p-4">
              <div className="text-2xl font-bold text-light-on-error-container">
                {roadmap.summary.blocked_tasks}
              </div>
              <div className="text-xs text-light-on-error-container">
                Blocked by Prerequisite
              </div>
            </div>
          </div>

          {/* C. ACQUISITION ROADMAP (Topological Waves — screen view) */}
          <div className="no-print rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4">
            <div>
              <h3 className="font-headline text-lg font-semibold text-navy">
                Acquisition Roadmap (Dependency Order)
              </h3>
              <p className="text-xs text-gov-text mt-0.5">
                {roadmap.timeline_note}
              </p>
            </div>

            <div className="flex flex-col gap-4">
              {roadmap.dependency_waves.map((wave) => (
                <div
                  key={wave.wave_number}
                  className="rounded border border-gov-grey bg-gov-light/50 p-4 flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-navy">{wave.label}</strong>
                    <span className="px-2.5 py-0.5 rounded bg-light-surface border border-gov-grey text-[11px] font-semibold text-navy">
                      {wave.is_parallel
                        ? "Can be prepared in parallel"
                        : "Single / Sequential Task"}
                    </span>
                  </div>
                  <p className="text-xs text-gov-text">{wave.explanation}</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {wave.document_ids.map((docId) => {
                      const task = taskByDocId.get(docId);
                      const doc = docById.get(docId);
                      if (!task || !doc) return null;
                      const badge = TASK_STATUS_LABEL[task.status];

                      return (
                        <div
                          key={task.task_id}
                          className="rounded-xl border border-slate-200/90 bg-white p-3.5 flex flex-col gap-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-sm font-semibold text-navy">
                                {task.document_name}
                              </span>
                              <span className="text-[11px] text-gov-text">
                                {task.action}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold shrink-0 ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>

                          {task.depends_on.length > 0 && (
                            <div className="text-[11px] text-navy bg-gov-sky/15 rounded px-2 py-1">
                              <strong>Prerequisite:</strong>{" "}
                              {task.depends_on
                                .map((d) => docById.get(d)?.document_name ?? d)
                                .join(", ")}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gov-text pt-1 border-t border-gov-grey/50">
                            <span>{task.waiting_period_display}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveDocDetail(
                                  activeDocDetail?.document_id === doc.document_id
                                    ? null
                                    : doc,
                                )
                              }
                              className="font-semibold text-gov-primary hover:underline cursor-pointer"
                            >
                              {activeDocDetail?.document_id === doc.document_id
                                ? "Hide details"
                                : "Why needed & steps"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* D. DOCUMENT DETAILS DRAWER (when selected) */}
          {activeDocDetail && (
            <div className="no-print rounded border-2 border-gov-primary bg-gov-sky/15 p-5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-headline text-lg font-semibold text-navy">
                  Document Details: {activeDocDetail.document_name}
                </h4>
                <button
                  type="button"
                  onClick={() => setActiveDocDetail(null)}
                  className="text-xs font-semibold text-gov-primary hover:underline cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-xs text-navy">
                <strong>Required by:</strong>{" "}
                {activeDocDetail.related_scheme_names.join(" • ")}
              </p>
              <p className="text-xs text-navy">
                <strong>Prerequisites:</strong>{" "}
                {activeDocDetail.dependencies.length > 0
                  ? activeDocDetail.dependencies
                      .map((d) => docById.get(d)?.document_name ?? d)
                      .join(", ")
                  : "None (independent document)"}
              </p>
              <p className="text-xs text-navy">
                <strong>Processing time:</strong>{" "}
                {activeDocDetail.waiting_period_display}
              </p>
              {activeDocDetail.notes.length > 0 && (
                <ul className="list-disc list-inside text-xs text-gov-text">
                  {activeDocDetail.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* B & E. DOCUMENT CHECKLIST + PROGRESS TRACKING (screen view) */}
          <div className="no-print rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4">
            <div>
              <h3 className="font-headline text-lg font-semibold text-navy">
                Merged Document Checklist &amp; Progress Tracker
              </h3>
              <p className="text-xs text-gov-text mt-0.5">
                {roadmap.disclaimer}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              {roadmap.documents.map((doc) => {
                const task = taskByDocId.get(doc.document_id);
                const currentStatus = task?.status ?? "available";
                return (
                  <div
                    key={doc.document_id}
                    className="rounded border border-gov-grey p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-navy">
                            {doc.document_name}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-medium text-navy capitalize">
                            {doc.required_status}
                          </span>
                          {doc.applicability === "not_required" && (
                            <span className="px-2 py-0.5 rounded bg-gov-light text-[11px] text-gov-text">
                              Not required for your profile
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-gov-sky/20 text-[11px] font-medium text-navy">
                            Vault: {doc.citizen_status}
                            {doc.vault_verified ? " (verified)" : " (unverified)"}
                          </span>
                        </div>
                        <span className="text-xs text-gov-text">
                          <strong>Schemes:</strong>{" "}
                          {doc.related_scheme_names.join(", ")}
                        </span>
                        <span className="text-xs text-gov-text">
                          <strong>Waiting period:</strong>{" "}
                          {doc.waiting_period_display}
                        </span>
                      </div>

                      {doc.applicability !== "not_required" && (
                        <div className="flex items-center gap-2 shrink-0">
                          <label
                            htmlFor={`status-${doc.document_id}`}
                            className="text-xs font-semibold text-navy"
                          >
                            Progress:
                          </label>
                          <select
                            id={`status-${doc.document_id}`}
                            value={currentStatus}
                            onChange={(e) =>
                              void handleTaskStatusChange(
                                doc.document_id,
                                e.target.value as TaskStatus,
                              )
                            }
                            className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-navy"
                          >
                            <option value="available">Ready to Obtain</option>
                            <option value="in_progress">In Progress</option>
                            <option value="needs_review">Needs Review</option>
                            <option value="blocked">Blocked</option>
                            <option value="completed">Completed (Self-Marked)</option>
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <label
                        htmlFor={`note-${doc.document_id}`}
                        className="text-[11px] font-medium text-gov-text shrink-0"
                      >
                        Personal note:
                      </label>
                      <input
                        id={`note-${doc.document_id}`}
                        type="text"
                        value={progress.notes[doc.document_id] ?? ""}
                        onChange={(e) =>
                          handleNoteChange(doc.document_id, e.target.value)
                        }
                        placeholder="e.g. Application submitted at Setu / CSC..."
                        className="flex-1 h-8 px-2.5 rounded border border-gov-grey text-xs text-navy"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* PRINTABLE & OFFLINE-FRIENDLY CHECKLIST (visible when printing, clean layout) */}
          <div className="hidden print:block bg-white text-black p-4">
            <div className="border-b-2 border-black pb-3 mb-4">
              <h2 className="text-xl font-bold">
                Sevarth — Printable Document Checklist
              </h2>
              <p className="text-xs mt-1">
                Generated on: {generatedDate}
                {profile.full_name ? ` • Citizen: ${profile.full_name}` : ""}
              </p>
              <p className="text-xs mt-1">
                Schemes:{" "}
                {roadmap.schemes.map((s) => s.scheme_name).join(" | ")}
              </p>
              <p className="text-[11px] italic mt-1">{roadmap.disclaimer}</p>
            </div>

            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-black text-left">
                  <th className="py-2 pr-2 w-8">Done</th>
                  <th className="py-2 pr-2">Document &amp; Stage</th>
                  <th className="py-2 pr-2">Related Schemes</th>
                  <th className="py-2 pr-2">Prerequisites &amp; Timeline</th>
                  <th className="py-2 w-40">Notes</th>
                </tr>
              </thead>
              <tbody>
                {roadmap.tasks.map((task) => {
                  const doc = docById.get(task.document_id);
                  const checked = task.status === "completed";
                  return (
                    <tr
                      key={`print-${task.task_id}`}
                      className="border-b border-gray-300 align-top"
                    >
                      <td className="py-2 pr-2 font-mono text-sm">
                        {checked ? "[x]" : "[ ]"}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="font-semibold">
                          {task.document_name}
                        </div>
                        <div className="text-[11px] text-gray-700">
                          Stage {task.wave_number} •{" "}
                          {task.is_independent ? "Independent" : "Dependent"} •{" "}
                          {task.required_status}
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        {task.related_scheme_names.join(", ")}
                      </td>
                      <td className="py-2 pr-2">
                        <div>
                          Deps:{" "}
                          {task.depends_on.length > 0
                            ? task.depends_on
                                .map((d) => docById.get(d)?.document_name ?? d)
                                .join(", ")
                            : "None"}
                        </div>
                        <div>{doc?.waiting_period_display}</div>
                      </td>
                      <td className="py-2">
                        {progress.notes[task.document_id] || "__________________"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Module 7 Application Readiness & Risk Assessment */}
      <ReadinessPanel
        selectedSchemeIds={selectedSchemeIds}
        profile={profile}
        evaluatedSchemes={evaluatedSchemes}
        baseHeldDocuments={heldDocumentsPayload}
      />
    </section>
  );
}
