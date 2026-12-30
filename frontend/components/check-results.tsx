"use client";

import Link from "next/link";
import type {
  CitizenProfileInput,
  ClarificationAnswer,
  ConditionResult,
  ConflictHistoryEntry,
  EligibilityQuestion,
  EligibilityResponse,
  ExpectedStatus,
  FieldConflict,
  PersonaDocumentHeld,
  PersonaScalar,
  ResolvedConflictInput,
  SchemeEligibilityResult,
} from "../lib/types";
import { ClarifyPanel } from "./clarify-panel";
import { RoadmapPanel } from "./roadmap-panel";

const STATUS_BADGE: Record<
  ExpectedStatus,
  { label: string; badgeClass: string; borderClass: string }
> = {
  likely_eligible: {
    label: "Likely eligible",
    badgeClass:
      "bg-success-container text-on-success-container border-light-secondary",
    borderClass: "border-light-secondary/60",
  },
  incomplete: {
    label: "Needs more information",
    badgeClass:
      "bg-warning-container text-on-warning-container border-warning/40",
    borderClass: "border-warning/40",
  },
  conflicting: {
    label: "Conflicting information",
    badgeClass:
      "bg-light-error-container text-light-on-error-container border-light-error/50",
    borderClass: "border-light-error/50",
  },
  not_eligible: {
    label: "Not eligible",
    badgeClass: "bg-gov-light text-gov-text border-gov-grey",
    borderClass: "border-gov-grey",
  },
};

function ConditionList({
  title,
  items,
  tone,
}: {
  title: string;
  items: ConditionResult[];
  tone: "passed" | "failed" | "unknown" | "conflicting";
}) {
  if (items.length === 0) return null;

  const dotClass =
    tone === "passed"
      ? "bg-success"
      : tone === "failed"
        ? "bg-gov-text"
        : tone === "conflicting"
          ? "bg-light-error"
          : "bg-warning";

  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-navy">
        {title} ({items.length})
      </h4>
      <ul className="flex flex-col gap-1.5">
        {items.map((cond, idx) => (
          <li
            key={`${cond.field}-${cond.operator}-${idx}`}
            className="flex items-start gap-2 rounded bg-gov-light/70 px-3 py-2 text-xs text-gov-text"
          >
            <span
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotClass}`}
              aria-hidden="true"
            />
            <span>{cond.explanation}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SchemeResultCard({
  item,
  onCompleteFields,
  onResolveConflict,
  busy,
}: {
  item: SchemeEligibilityResult;
  onCompleteFields: (fields: string[]) => void;
  onResolveConflict: (field: string, chosenValue: PersonaScalar) => void;
  busy: boolean;
}) {
  const style = STATUS_BADGE[item.status];
  const fieldsToResolve = Array.from(
    new Set([
      ...item.missing_conditions.map((c) => c.field),
      ...item.conflicting_conditions.map((c) => c.field),
    ]),
  );

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4 ${style.borderClass}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-navy">
              {item.level === "State" && item.state
                ? `${item.state} State Scheme`
                : "Central Scheme"}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded border text-xs font-semibold ${style.badgeClass}`}
            >
              {item.applicable ? style.label : "Not applicable (other state)"}
            </span>
          </div>
          <h3 className="font-headline text-lg font-semibold text-navy mt-1">
            {item.scheme_name}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {item.catalog_slug && (
            <Link
              href={`/schemes/${encodeURIComponent(item.catalog_slug)}`}
              className="px-3 py-1.5 rounded-xl border border-slate-200/90 bg-white hover:border-gov-primary text-xs font-semibold text-navy"
            >
              View Scheme Record
            </Link>
          )}
          <a
            href={item.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-gov-primary text-gov-primary hover:bg-gov-light text-xs font-semibold"
          >
            <span>Official Portal</span>
            <span className="material-symbols-outlined text-sm" aria-hidden="true">
              open_in_new
            </span>
          </a>
        </div>
      </div>

      <p className="text-sm text-gov-text leading-relaxed">{item.explanation}</p>

      <div className="flex flex-col gap-3">
        <ConditionList
          title="Matched Conditions"
          items={item.matched_conditions}
          tone="passed"
        />
        <ConditionList
          title="Failed Conditions"
          items={item.failed_conditions}
          tone="failed"
        />
        <ConditionList
          title="Missing Information"
          items={item.missing_conditions}
          tone="unknown"
        />
        <ConditionList
          title="Conflicting Information"
          items={item.conflicting_conditions}
          tone="conflicting"
        />
      </div>

      {item.follow_up_questions.length > 0 && (
        <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-navy">
              Follow-Up Questions
            </h4>
            <button
              type="button"
              disabled={busy}
              onClick={() => onCompleteFields(fieldsToResolve)}
              className="px-3 py-1.5 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Complete Missing Information
            </button>
          </div>
          <ul className="flex flex-col gap-2.5">
            {item.follow_up_questions.map((fq) => (
              <li
                key={`${fq.field}-${fq.reason}`}
                className="rounded bg-light-surface border border-gov-grey p-3 text-sm text-navy flex flex-col gap-2"
              >
                <span className="font-medium">{fq.question}</span>
                {fq.reason === "conflicting" && fq.conflict_options.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gov-text">
                      Confirm correct value:
                    </span>
                    {fq.conflict_options.map((opt, idx) => (
                      <button
                        key={`${fq.field}-${idx}`}
                        type="button"
                        disabled={busy}
                        onClick={() => onResolveConflict(fq.field, opt.value)}
                        className="px-2.5 py-1 rounded border border-gov-primary bg-gov-light hover:bg-gov-primary hover:text-on-gov-primary text-xs font-semibold text-navy cursor-pointer disabled:opacity-50"
                      >
                        Use {String(opt.value)} ({opt.source})
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {item.notes_and_exceptions.length > 0 && (
        <details className="text-xs text-gov-text border-t border-gov-grey pt-3">
          <summary className="cursor-pointer font-semibold text-gov-primary">
            Official Notes, Exceptions &amp; Source Metadata (checked {item.checked_on})
          </summary>
          <ul className="mt-2 list-disc list-inside flex flex-col gap-1">
            {item.notes_and_exceptions.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

export function CheckResults({
  response,
  profile,
  questions,
  conflicts,
  conflictHistory,
  resolvedFieldsBanner,
  clarifyOpen,
  clarifyFocusFields,
  clarifyError,
  personaDocuments,
  busy,
  onEditAnswers,
  onOpenClarify,
  onCloseClarify,
  onSubmitClarifications,
  onResolveConflict,
  onStartOver,
}: {
  response: EligibilityResponse;
  profile: CitizenProfileInput;
  questions: EligibilityQuestion[];
  conflicts: FieldConflict[];
  conflictHistory: ConflictHistoryEntry[];
  resolvedFieldsBanner: string[];
  clarifyOpen: boolean;
  clarifyFocusFields: string[];
  clarifyError: string;
  personaDocuments: PersonaDocumentHeld[];
  busy: boolean;
  onEditAnswers: () => void;
  onOpenClarify: (fields: string[]) => void;
  onCloseClarify: () => void;
  onSubmitClarifications: (
    answers: ClarificationAnswer[],
    resolvedConflicts: ResolvedConflictInput[],
  ) => void;
  onResolveConflict: (field: string, chosenValue: PersonaScalar) => void;
  onStartOver: () => void;
}) {
  const { summary, grouped } = response;
  const groups: Array<{
    key: keyof typeof grouped;
    title: string;
    description: string;
    items: SchemeEligibilityResult[];
  }> = [
    {
      key: "likely_eligible",
      title: "A. Likely Eligible",
      description:
        "All currently encoded rules for these schemes are satisfied based on your answers.",
      items: grouped.likely_eligible,
    },
    {
      key: "incomplete",
      title: "B. Needs More Information",
      description:
        "No encoded condition failed, but one or more required answers are missing or marked unknown.",
      items: grouped.incomplete,
    },
    {
      key: "conflicting",
      title: "C. Conflicting Information",
      description:
        "Unresolved conflicting values exist for one or more rules. Confirm the accurate value to re-evaluate.",
      items: grouped.conflicting,
    },
    {
      key: "not_eligible",
      title: "D. Not Eligible",
      description:
        "At least one known condition did not meet the currently encoded scheme criteria.",
      items: grouped.not_eligible,
    },
  ];

  return (
    <section aria-label="Eligibility Evaluation Results" className="flex flex-col gap-6">
      <div className="no-print flex flex-col gap-6">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 to-teal-50/60 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy">
              Preliminary Rule-Based Assessment
            </span>
            <p className="text-sm text-navy font-medium">
              {response.guidance_disclaimer}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={onEditAnswers}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-gov-primary hover:border-gov-primary hover:bg-gov-sky/40 transition-colors text-xs font-semibold cursor-pointer"
            >
              Edit Answers
            </button>
            <button
              type="button"
              onClick={onStartOver}
              className="px-3.5 py-2 rounded-xl border border-slate-200/90 bg-white text-navy hover:bg-gov-light text-xs font-semibold cursor-pointer"
            >
              Start Over
            </button>
          </div>
        </div>

        {resolvedFieldsBanner.length > 0 && (
          <div className="rounded border border-light-secondary bg-success-container/60 p-4 text-xs font-medium text-on-success-container">
            <strong>Updated &amp; re-evaluated:</strong> Resolved{" "}
            {resolvedFieldsBanner.join(", ")}.{" "}
            {response.follow_up_questions.length > 0
              ? `${response.follow_up_questions.length} follow-up question(s) still remain.`
              : "All currently needed follow-up questions are resolved."}
          </div>
        )}

        {/* Summary Counts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
            <div className="text-2xl font-bold text-navy">{summary.total_evaluated}</div>
            <div className="text-xs font-medium text-gov-text">Schemes Evaluated</div>
          </div>
          <div className="rounded border border-light-secondary/50 bg-success-container/50 p-4">
            <div className="text-2xl font-bold text-on-success-container">
              {summary.likely_eligible}
            </div>
            <div className="text-xs font-medium text-on-success-container">
              Likely Eligible
            </div>
          </div>
          <div className="rounded border border-warning/40 bg-warning-container/60 p-4">
            <div className="text-2xl font-bold text-on-warning-container">
              {summary.incomplete}
            </div>
            <div className="text-xs font-medium text-on-warning-container">
              Needs More Info
            </div>
          </div>
          <div className="rounded border border-light-error/40 bg-light-error-container/60 p-4">
            <div className="text-2xl font-bold text-light-on-error-container">
              {summary.conflicting}
            </div>
            <div className="text-xs font-medium text-light-on-error-container">
              Conflicting
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-2xl font-bold text-navy">{summary.not_eligible}</div>
            <div className="text-xs font-medium text-gov-text">Not Eligible</div>
          </div>
        </div>

        {/* Global Follow-up Action Banner */}
        {response.follow_up_questions.length > 0 && !clarifyOpen && (
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <strong className="text-sm text-navy block">
                {response.follow_up_questions.length} follow-up question
                {response.follow_up_questions.length === 1 ? "" : "s"} can refine your results
              </strong>
              <span className="text-xs text-gov-text">
                Answer missing fields or confirm conflicts right here—no need to restart.
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onOpenClarify(response.follow_up_questions.map((q) => q.field))
              }
              className="px-4 py-2 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
            >
              Complete Information
            </button>
          </div>
        )}

        {/* Inline Module 5 Clarification Panel */}
        {clarifyOpen && response.follow_up_questions.length > 0 && (
          <ClarifyPanel
            evaluation={response}
            questions={questions}
            conflicts={conflicts}
            conflictHistory={conflictHistory}
            busy={busy}
            error={clarifyError}
            focusFields={clarifyFocusFields}
            onSubmitClarifications={onSubmitClarifications}
            onClose={onCloseClarify}
          />
        )}

        {/* Four Priority Groups */}
        {groups.map((group) => (
          <div key={group.key} className="flex flex-col gap-3">
            <div className="border-b border-gov-grey pb-2">
              <h2 className="font-headline text-xl font-semibold text-navy">
                {group.title} ({group.items.length})
              </h2>
              <p className="text-xs text-gov-text mt-0.5">{group.description}</p>
            </div>
            {group.items.length === 0 ? (
              <div className="rounded border border-dashed border-gov-grey bg-light-surface p-5 text-sm text-gov-text">
                No schemes in this category for your current answers.
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {group.items.map((item) => (
                  <SchemeResultCard
                    key={item.scheme_id}
                    item={item}
                    busy={busy}
                    onCompleteFields={onOpenClarify}
                    onResolveConflict={onResolveConflict}
                  />
                ))}
              </div>
            )}
          </div>
        ))}

        {/* Other-State Schemes (when citizen clearly resides outside Maharashtra) */}
        {grouped.not_applicable.length > 0 && (
          <details className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
            <summary className="cursor-pointer text-sm font-semibold text-navy">
              State Schemes Outside Your Reported State ({grouped.not_applicable.length})
            </summary>
            <p className="text-xs text-gov-text mt-1 mb-3">
              These Maharashtra State schemes were not evaluated as applicable because your reported state of residence is outside Maharashtra.
            </p>
            <div className="flex flex-col gap-3">
              {grouped.not_applicable.map((item) => (
                <SchemeResultCard
                  key={item.scheme_id}
                  item={item}
                  busy={busy}
                  onCompleteFields={onOpenClarify}
                  onResolveConflict={onResolveConflict}
                />
              ))}
            </div>
          </details>
        )}
      </div>

      {/* Module 6 Personalized Document Dependency Roadmap + Printable Checklist */}
      <RoadmapPanel
        profile={profile}
        evaluatedSchemes={response.results}
        personaDocuments={personaDocuments}
      />
    </section>
  );
}
