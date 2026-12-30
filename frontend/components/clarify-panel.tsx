"use client";

import { useMemo, useState } from "react";
import type {
  ClarificationAnswer,
  ConflictHistoryEntry,
  EligibilityQuestion,
  EligibilityResponse,
  FieldConflict,
  PersonaScalar,
  ResolvedConflictInput,
} from "../lib/types";

export function ClarifyPanel({
  evaluation,
  questions,
  conflicts,
  conflictHistory,
  busy,
  error,
  focusFields,
  onSubmitClarifications,
  onClose,
}: {
  evaluation: EligibilityResponse;
  questions: EligibilityQuestion[];
  conflicts: FieldConflict[];
  conflictHistory: ConflictHistoryEntry[];
  busy: boolean;
  error: string;
  focusFields: string[];
  onSubmitClarifications: (
    answers: ClarificationAnswer[],
    resolvedConflicts: ResolvedConflictInput[],
  ) => void;
  onClose: () => void;
}) {
  const questionByField = useMemo(
    () => new Map(questions.map((q) => [q.field, q])),
    [questions],
  );

  const missingQuestions = useMemo(() => {
    const items = evaluation.follow_up_questions.filter(
      (fq) => fq.reason === "missing",
    );
    if (focusFields.length === 0) return items;
    const focused = items.filter((i) => focusFields.includes(i.field));
    const rest = items.filter((i) => !focusFields.includes(i.field));
    return [...focused, ...rest];
  }, [evaluation.follow_up_questions, focusFields]);

  const conflictingQuestions = useMemo(
    () =>
      evaluation.follow_up_questions.filter(
        (fq) => fq.reason === "conflicting",
      ),
    [evaluation.follow_up_questions],
  );

  const [draftAnswers, setDraftAnswers] = useState<
    Record<string, PersonaScalar | "UNKNOWN">
  >({});
  const [selectedConflicts, setSelectedConflicts] = useState<
    Record<string, { value: PersonaScalar; source: string }>
  >({});
  const [customConflictInputs, setCustomConflictInputs] = useState<
    Record<string, string>
  >({});
  const [localError, setLocalError] = useState("");

  function handleAnswerChange(field: string, val: PersonaScalar | "UNKNOWN") {
    setLocalError("");
    setDraftAnswers((prev) => ({ ...prev, [field]: val }));
  }

  function handleSelectConflict(
    field: string,
    value: PersonaScalar,
    source: string,
  ) {
    setLocalError("");
    setSelectedConflicts((prev) => ({ ...prev, [field]: { value, source } }));
  }

  function handleApplyCustomConflict(field: string) {
    const raw = (customConflictInputs[field] ?? "").trim();
    if (!raw) {
      setLocalError(`Enter a corrected value for ${field} before confirming.`);
      return;
    }
    const qMeta = questionByField.get(field);
    let parsed: PersonaScalar = raw;
    if (qMeta?.input_type === "number") {
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        setLocalError(`${qMeta.label} must be 0 or greater.`);
        return;
      }
      parsed = field === "class_10_percentage" ? num : Math.trunc(num);
    } else if (qMeta?.input_type === "boolean") {
      if (raw !== "true" && raw !== "false") {
        setLocalError(`Select Yes or No for ${qMeta.label}.`);
        return;
      }
      parsed = raw === "true";
    }
    handleSelectConflict(field, parsed, "Citizen Corrected Value");
  }

  function handleSubmit() {
    setLocalError("");
    const answers: ClarificationAnswer[] = [];
    for (const [field, val] of Object.entries(draftAnswers)) {
      if (val === "UNKNOWN") {
        answers.push({ field, mark_unknown: true });
      } else {
        const qMeta = questionByField.get(field);
        if (qMeta?.input_type === "number" && typeof val === "number") {
          if (qMeta.min !== null && val < qMeta.min) {
            setLocalError(`${qMeta.label} must be at least ${qMeta.min}.`);
            return;
          }
          if (qMeta.max !== null && val > qMeta.max) {
            setLocalError(`${qMeta.label} must be at most ${qMeta.max}.`);
            return;
          }
        }
        answers.push({ field, value: val, mark_unknown: false });
      }
    }

    const resolvedConflicts: ResolvedConflictInput[] = Object.entries(
      selectedConflicts,
    ).map(([field, chosen]) => ({
      field,
      selected_value: chosen.value,
      resolution_source: chosen.source,
    }));

    if (answers.length === 0 && resolvedConflicts.length === 0) {
      setLocalError(
        "Answer at least one missing question or confirm a conflicting value before submitting.",
      );
      return;
    }

    onSubmitClarifications(answers, resolvedConflicts);
  }

  const combinedHistory = useMemo(() => {
    if (conflictHistory.length > 0) return conflictHistory;
    return conflicts.map((c) => ({
      field: c.field,
      entries: c.entries,
      resolved: c.resolved,
      resolved_value: c.resolved_value ?? null,
      resolved_at: c.resolved_at ?? null,
      resolution_source: c.resolution_source ?? null,
    }));
  }, [conflictHistory, conflicts]);

  return (
    <section
      aria-label="Complete Information and Resolve Conflicts"
      className="no-print rounded border-2 border-gov-primary bg-light-surface p-5 sm:p-6 flex flex-col gap-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gov-grey pb-3">
        <div>
          <h2 className="font-headline text-xl font-semibold text-navy">
            Complete Missing &amp; Conflicting Information
          </h2>
          <p className="text-xs text-gov-text mt-0.5">
            Update only what is needed—your existing answers are preserved and eligibility will re-run automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-navy hover:border-gov-primary cursor-pointer"
        >
          Close Panel
        </button>
      </div>

      {(localError || error) && (
        <div
          role="alert"
          className="rounded border border-light-error bg-light-error-container p-3 text-xs font-medium text-light-on-error-container"
        >
          {localError || error}
        </div>
      )}

      {/* B. PLEASE CONFIRM (Conflicting Fields) */}
      {conflictingQuestions.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-light-on-error-container">
            Please Confirm (Conflicting Information)
          </h3>
          {conflictingQuestions.map((fq) => {
            const qMeta = questionByField.get(fq.field);
            const selected = selectedConflicts[fq.field];
            return (
              <div
                key={`clarify-conflict-${fq.field}`}
                className="rounded border border-light-error/60 bg-light-error-container/15 p-4 flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-navy">
                    {fq.question}
                  </span>
                  <span className="text-xs text-gov-text">
                    Affects schemes: {fq.scheme_ids.join(", ")}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {fq.conflict_options.map((opt, idx) => {
                    const isSelected =
                      selected && selected.value === opt.value;
                    return (
                      <button
                        key={`${fq.field}-opt-${idx}`}
                        type="button"
                        onClick={() =>
                          handleSelectConflict(fq.field, opt.value, opt.source)
                        }
                        className={`px-3 py-2 rounded border text-xs font-semibold cursor-pointer ${
                          isSelected
                            ? "border-gov-primary bg-gov-primary text-on-gov-primary"
                            : "border-gov-grey bg-light-surface text-navy hover:border-gov-primary"
                        }`}
                      >
                        Use {String(opt.value)} ({opt.source})
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center pt-1">
                  <span className="text-xs font-medium text-gov-text shrink-0">
                    Or enter a corrected value:
                  </span>
                  {qMeta?.input_type === "select" ? (
                    <select
                      value={customConflictInputs[fq.field] ?? ""}
                      onChange={(e) =>
                        setCustomConflictInputs((prev) => ({
                          ...prev,
                          [fq.field]: e.target.value,
                        }))
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-navy flex-1"
                    >
                      <option value="">-- Choose correct option --</option>
                      {qMeta.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : qMeta?.input_type === "boolean" ? (
                    <select
                      value={customConflictInputs[fq.field] ?? ""}
                      onChange={(e) =>
                        setCustomConflictInputs((prev) => ({
                          ...prev,
                          [fq.field]: e.target.value,
                        }))
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-navy flex-1"
                    >
                      <option value="">-- Choose Yes/No --</option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : (
                    <input
                      type={qMeta?.input_type === "number" ? "number" : "text"}
                      min={0}
                      value={customConflictInputs[fq.field] ?? ""}
                      onChange={(e) =>
                        setCustomConflictInputs((prev) => ({
                          ...prev,
                          [fq.field]: e.target.value,
                        }))
                      }
                      placeholder={`Enter correct ${qMeta?.label ?? fq.field}`}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-navy flex-1"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => handleApplyCustomConflict(fq.field)}
                    className="h-9 px-3 rounded bg-navy text-on-navy text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Confirm Custom Value
                  </button>
                </div>

                {selected && (
                  <div className="text-xs font-semibold text-on-success-container bg-success-container/60 rounded px-2.5 py-1 self-start">
                    Pending confirmation: {String(selected.value)} ({selected.source})
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* A. NEEDS YOUR INFORMATION (Missing / Unknown Fields) */}
      {missingQuestions.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-navy">
            Needs Your Information ({missingQuestions.length})
          </h3>
          {missingQuestions.map((fq) => {
            const qMeta = questionByField.get(fq.field);
            const draft = draftAnswers[fq.field];
            const isMarkedUnknown = draft === "UNKNOWN";
            const isHighlighted = focusFields.includes(fq.field);

            return (
              <div
                key={`clarify-missing-${fq.field}`}
                className={`rounded border p-4 flex flex-col gap-2.5 ${
                  isHighlighted
                    ? "border-gov-primary bg-gov-sky/15"
                    : "border-gov-grey bg-gov-light/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`clarify-${fq.field}`}
                    className="text-sm font-semibold text-navy"
                  >
                    {qMeta?.question ?? fq.question}
                  </label>
                  <span className="text-[11px] font-medium text-gov-text">
                    Affects: {fq.scheme_ids.join(", ")}
                  </span>
                </div>

                {qMeta?.input_type === "boolean" ? (
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: "Yes", val: true },
                      { label: "No", val: false },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => handleAnswerChange(fq.field, opt.val)}
                        className={`px-3.5 py-1.5 rounded border text-xs font-semibold cursor-pointer ${
                          draft === opt.val
                            ? "border-gov-primary bg-gov-primary text-on-gov-primary"
                            : "border-gov-grey bg-light-surface text-navy hover:border-gov-primary"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAnswerChange(fq.field, "UNKNOWN")}
                      className={`px-3.5 py-1.5 rounded border text-xs font-semibold cursor-pointer ${
                        isMarkedUnknown
                          ? "border-warning bg-warning-container text-on-warning-container"
                          : "border-gov-grey bg-light-surface text-gov-text"
                      }`}
                    >
                      Still unsure
                    </button>
                  </div>
                ) : qMeta?.input_type === "select" ? (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      id={`clarify-${fq.field}`}
                      value={isMarkedUnknown || draft === undefined ? "" : String(draft)}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleAnswerChange(fq.field, e.target.value);
                        }
                      }}
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-navy"
                    >
                      <option value="">-- Select an option --</option>
                      {qMeta.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleAnswerChange(fq.field, "UNKNOWN")}
                      className={`px-3 h-9 rounded border text-xs font-semibold cursor-pointer ${
                        isMarkedUnknown
                          ? "border-warning bg-warning-container text-on-warning-container"
                          : "border-gov-grey bg-light-surface text-gov-text"
                      }`}
                    >
                      Still unsure
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id={`clarify-${fq.field}`}
                      type="number"
                      min={qMeta?.min ?? 0}
                      max={qMeta?.max ?? undefined}
                      step={fq.field === "class_10_percentage" ? "0.1" : "1"}
                      value={
                        isMarkedUnknown || draft === undefined
                          ? ""
                          : String(draft)
                      }
                      placeholder={qMeta?.placeholder ?? "Enter value"}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") return;
                        const num = Number(raw);
                        if (Number.isFinite(num)) {
                          handleAnswerChange(
                            fq.field,
                            fq.field === "class_10_percentage"
                              ? num
                              : Math.trunc(num),
                          );
                        }
                      }}
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-navy"
                    />
                    <button
                      type="button"
                      onClick={() => handleAnswerChange(fq.field, "UNKNOWN")}
                      className={`px-3 h-9 rounded border text-xs font-semibold cursor-pointer ${
                        isMarkedUnknown
                          ? "border-warning bg-warning-container text-on-warning-container"
                          : "border-gov-grey bg-light-surface text-gov-text"
                      }`}
                    >
                      Still unsure
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Preserved Conflict History */}
      {combinedHistory.length > 0 && (
        <details className="rounded border border-gov-grey bg-gov-light/50 p-3 text-xs">
          <summary className="cursor-pointer font-semibold text-navy">
            Conflict History ({combinedHistory.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {combinedHistory.map((h) => (
              <li key={h.field} className="rounded bg-light-surface border border-gov-grey p-2">
                <strong className="text-navy">{h.field}:</strong>{" "}
                {h.entries
                  .map((e) => `${String(e.value)} (${e.source})`)
                  .join(" vs ")}{" "}
                —{" "}
                {h.resolved ? (
                  <span className="font-semibold text-on-success-container">
                    Resolved to {String(h.resolved_value)} ({h.resolution_source})
                  </span>
                ) : (
                  <span className="font-semibold text-light-on-error-container">
                    Unresolved
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gov-grey">
        <span className="text-xs text-gov-text">
          {Object.keys(draftAnswers).length} answer(s) &amp;{" "}
          {Object.keys(selectedConflicts).length} conflict confirmation(s) ready
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={handleSubmit}
          className="px-5 py-2.5 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-sm font-semibold cursor-pointer disabled:opacity-50"
        >
          {busy ? "Re-evaluating..." : "Submit Clarifications & Re-evaluate"}
        </button>
      </div>
    </section>
  );
}
