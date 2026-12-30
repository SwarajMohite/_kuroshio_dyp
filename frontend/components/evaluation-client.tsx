"use client";

import { useEffect, useState } from "react";
import { runEvaluationSuite } from "../lib/api";
import type { EvaluationRunResponse, ExpectedStatus } from "../lib/types";

const CLASSES: ExpectedStatus[] = [
  "likely_eligible",
  "not_eligible",
  "incomplete",
  "conflicting",
];

function formatMetric(value: number | null): string {
  return value === null ? "N/A" : `${value.toFixed(1)}%`;
}

export function EvaluationClient() {
  const [report, setReport] = useState<EvaluationRunResponse | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "failed">("all");

  async function executeEvaluation() {
    setBusy(true);
    setError("");
    try {
      const res = await runEvaluationSuite({
        include_document_metrics: true,
        include_readiness_metrics: true,
      });
      setReport(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not run synthetic evaluation suite.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    runEvaluationSuite({
      include_document_metrics: true,
      include_readiness_metrics: true,
    })
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function exportJsonReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sevarth-evaluation-${report.run_id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="flex-1 bg-gov-light py-6 sm:py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
        {/* Header & Actions */}
        <section className="sevarth-page-header p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-navy to-gov-primary text-white flex items-center justify-center shrink-0 shadow-xs">
              <span className="material-symbols-outlined text-[22px] text-gov-teal" aria-hidden="true">
                analytics
              </span>
            </span>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gov-primary">
                Module 8 — Live Measured Performance
              </span>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-navy tracking-tight">
                Synthetic Persona Evaluation Report
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
                Executes Sevarth&apos;s production eligibility, follow-up, document roadmap, and readiness engines against the controlled synthetic persona suite.
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => void executeEvaluation()}
              className="px-4 py-2 rounded-lg bg-navy text-white hover:bg-gov-primary text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {busy ? "Running..." : report ? "Refresh Results" : "Run Evaluation"}
            </button>
            {report && (
              <>
                <button
                  type="button"
                  onClick={exportJsonReport}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-gov-primary hover:border-gov-primary hover:bg-gov-sky/40 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-50 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Print Report
                </button>
              </>
            )}
          </div>
        </section>

        {busy && !report ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-8 shadow-[0_1px_2px_rgba(10,37,64,0.03)] text-center text-sm text-gov-text">
            Running production evaluation across synthetic personas...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded border border-light-error bg-light-error-container p-5 text-sm text-light-on-error-container"
          >
            <strong>Evaluation error:</strong> {error}
          </div>
        ) : report ? (
          <>
            {/* Run Metadata */}
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-wrap items-center justify-between gap-2 text-xs text-gov-text">
              <span>
                <strong>Run ID:</strong> <code>{report.run_id}</code>
              </span>
              <span>
                <strong>Generated:</strong>{" "}
                {new Date(report.generated_at).toLocaleString("en-IN")}
              </span>
              <span>
                <strong>Project:</strong> {report.project_name}
              </span>
            </div>

            {/* A. OVERALL EVALUATION SUMMARY */}
            <section aria-label="Overall Evaluation Summary" className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
                <div className="text-2xl font-bold text-navy">{report.total_personas}</div>
                <div className="text-xs text-gov-text">Personas Tested</div>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)]">
                <div className="text-2xl font-bold text-navy">{report.total_scenarios}</div>
                <div className="text-xs text-gov-text">Scheme Scenarios</div>
              </div>
              <div className="rounded border border-light-secondary/50 bg-success-container/50 p-4">
                <div className="text-2xl font-bold text-on-success-container">
                  {report.eligibility_metrics.correct_classifications}
                </div>
                <div className="text-xs text-on-success-container">Correct Classifications</div>
              </div>
              <div className="rounded border border-light-error/40 bg-light-error-container/50 p-4">
                <div className="text-2xl font-bold text-light-on-error-container">
                  {report.eligibility_metrics.incorrect_classifications}
                </div>
                <div className="text-xs text-light-on-error-container">Incorrect</div>
              </div>
              <div className="rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 to-teal-50/60 p-4">
                <div className="text-2xl font-bold text-navy">
                  {formatMetric(report.eligibility_metrics.accuracy_pct)}
                </div>
                <div className="text-xs text-navy">Eligibility Accuracy</div>
              </div>
            </section>

            {/* B & C. CLASSIFICATION PERFORMANCE & CONFUSION MATRIX */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
                <h2 className="font-headline text-lg font-semibold text-navy">
                  Classification Performance (Macro F1:{" "}
                  {formatMetric(report.eligibility_metrics.macro_f1_pct)})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-gov-grey text-left text-navy">
                        <th className="py-2 pr-3">Class</th>
                        <th className="py-2 pr-3">Support</th>
                        <th className="py-2 pr-3">Precision</th>
                        <th className="py-2 pr-3">Recall</th>
                        <th className="py-2">F1 Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.eligibility_metrics.per_class.map((row) => (
                        <tr key={row.status} className="border-b border-gov-grey/50">
                          <td className="py-2 pr-3 font-semibold text-navy">
                            {row.status}
                          </td>
                          <td className="py-2 pr-3">{row.support}</td>
                          <td className="py-2 pr-3">{formatMetric(row.precision_pct)}</td>
                          <td className="py-2 pr-3">{formatMetric(row.recall_pct)}</td>
                          <td className="py-2 font-semibold">{formatMetric(row.f1_pct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
                <h2 className="font-headline text-lg font-semibold text-navy">
                  Confusion Matrix (Expected ↓ vs Actual →)
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="border-b border-gov-grey text-left text-navy">
                        <th className="py-2 pr-2">Expected \ Actual</th>
                        {CLASSES.map((c) => (
                          <th key={c} className="py-2 px-1.5">
                            {c.replace("_", " ")}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {CLASSES.map((exp) => (
                        <tr key={exp} className="border-b border-gov-grey/50">
                          <td className="py-2 pr-2 font-semibold text-navy">
                            {exp.replace("_", " ")}
                          </td>
                          {CLASSES.map((act) => {
                            const count = report.confusion_matrix[exp]?.[act] ?? 0;
                            const isDiag = exp === act;
                            return (
                              <td
                                key={act}
                                className={`py-2 px-1.5 text-center font-semibold ${
                                  isDiag && count > 0
                                    ? "bg-success-container/50 text-on-success-container"
                                    : count > 0
                                      ? "bg-light-error-container/50 text-light-on-error-container"
                                      : "text-gov-text"
                                }`}
                              >
                                {count}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {/* D & E. UNCERTAINTY HANDLING & DOCUMENT EVALUATION */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
                <h2 className="font-headline text-lg font-semibold text-navy">
                  Uncertainty &amp; Follow-Up Handling (Module 5)
                </h2>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded bg-gov-light p-3">
                    <dt className="text-gov-text">Missing-Field Detection Rate</dt>
                    <dd className="text-lg font-bold text-navy mt-0.5">
                      {formatMetric(
                        report.uncertainty_metrics.missing_field_detection_rate_pct,
                      )}
                    </dd>
                    <span className="text-[11px] text-gov-text">
                      {report.uncertainty_metrics.correctly_detected_missing_fields} /{" "}
                      {report.uncertainty_metrics.expected_missing_fields_total} fields
                    </span>
                  </div>
                  <div className="rounded bg-gov-light p-3">
                    <dt className="text-gov-text">Conflict Detection Rate</dt>
                    <dd className="text-lg font-bold text-navy mt-0.5">
                      {formatMetric(
                        report.uncertainty_metrics.conflict_detection_rate_pct,
                      )}
                    </dd>
                    <span className="text-[11px] text-gov-text">
                      {report.uncertainty_metrics.correctly_detected_conflicts} /{" "}
                      {report.uncertainty_metrics.expected_conflicts_total} conflicts
                    </span>
                  </div>
                  <div className="rounded bg-gov-light p-3 col-span-2">
                    <dt className="text-gov-text">Follow-Up Question Duplication Rate</dt>
                    <dd className="text-lg font-bold text-navy mt-0.5">
                      {formatMetric(
                        report.uncertainty_metrics.question_duplication_rate_pct,
                      )}
                    </dd>
                    <span className="text-[11px] text-gov-text">
                      {report.uncertainty_metrics.duplicate_followup_questions_generated} duplicates out of{" "}
                      {report.uncertainty_metrics.total_followup_questions_generated} generated questions
                    </span>
                  </div>
                </dl>
              </section>

              <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3">
                <h2 className="font-headline text-lg font-semibold text-navy">
                  Document Checklist &amp; Readiness Evaluation (Modules 6 &amp; 7)
                </h2>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded bg-gov-light p-3">
                    <dt className="text-gov-text">Document Completeness</dt>
                    <dd className="text-lg font-bold text-navy mt-0.5">
                      {formatMetric(report.document_metrics.document_completeness_pct)}
                    </dd>
                    <span className="text-[11px] text-gov-text">
                      Missing from roadmap:{" "}
                      {report.document_metrics.missing_from_roadmap_count}
                    </span>
                  </div>
                  <div className="rounded bg-gov-light p-3">
                    <dt className="text-gov-text">Document Precision</dt>
                    <dd className="text-lg font-bold text-navy mt-0.5">
                      {formatMetric(report.document_metrics.document_precision_pct)}
                    </dd>
                    <span className="text-[11px] text-gov-text">
                      Extra mandatory docs:{" "}
                      {report.document_metrics.extra_mandatory_count}
                    </span>
                  </div>
                  <div className="rounded bg-gov-light p-3 col-span-2">
                    <dt className="text-gov-text">
                      Readiness Risk Distribution ({report.readiness_summary.total_schemes_assessed} schemes)
                    </dt>
                    <dd className="text-xs font-semibold text-navy mt-1">
                      LOW: {report.readiness_summary.low_risk_count} • MEDIUM:{" "}
                      {report.readiness_summary.medium_risk_count} • HIGH:{" "}
                      {report.readiness_summary.high_risk_count} • N/A:{" "}
                      {report.readiness_summary.not_applicable_count}
                    </dd>
                    <span className="text-[11px] text-gov-text block mt-1">
                      {report.readiness_summary.note}
                    </span>
                  </div>
                </dl>
              </section>
            </div>

            {/* Inconsistencies / Errors (if any) */}
            {report.errors_and_inconsistencies.length > 0 && (
              <section className="rounded border border-light-error bg-light-error-container/30 p-4 text-xs">
                <strong className="text-light-on-error-container block mb-1">
                  Errors &amp; Inconsistencies ({report.errors_and_inconsistencies.length})
                </strong>
                <ul className="list-disc list-inside text-navy">
                  {report.errors_and_inconsistencies.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </section>
            )}

            {/* F. PERSONA RESULTS */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold text-navy">
                  Per-Persona &amp; Scenario Results ({report.total_personas} personas)
                </h2>
                <div className="no-print flex gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterMode("all")}
                    className={`px-3 py-1 rounded border text-xs font-semibold cursor-pointer ${
                      filterMode === "all"
                        ? "border-gov-primary bg-gov-primary text-on-gov-primary"
                        : "border-gov-grey bg-light-surface text-navy"
                    }`}
                  >
                    All Scenarios
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode("failed")}
                    className={`px-3 py-1 rounded border text-xs font-semibold cursor-pointer ${
                      filterMode === "failed"
                        ? "border-light-error bg-light-error-container text-light-on-error-container"
                        : "border-gov-grey bg-light-surface text-navy"
                    }`}
                  >
                    Failed Only ({report.failed_scenarios.length})
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-gov-grey text-left text-navy">
                      <th className="py-2 pr-3">Persona</th>
                      <th className="py-2 pr-3">Scheme</th>
                      <th className="py-2 pr-3">Expected</th>
                      <th className="py-2 pr-3">Actual</th>
                      <th className="py-2 pr-3">Result</th>
                      <th className="py-2 pr-3">Missing / Conflicts</th>
                      <th className="py-2">Document Checklist</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.persona_results.flatMap((p) =>
                      p.scenario_results
                        .filter((s) => (filterMode === "failed" ? !s.passed : true))
                        .map((s) => (
                          <tr
                            key={`${p.persona_id}-${s.scheme_id}`}
                            className="border-b border-gov-grey/50 align-top"
                          >
                            <td className="py-2 pr-3 font-semibold text-navy">
                              {s.persona_name}
                            </td>
                            <td className="py-2 pr-3">{s.scheme_name}</td>
                            <td className="py-2 pr-3">{s.expected_status}</td>
                            <td className="py-2 pr-3">{s.actual_status ?? "error"}</td>
                            <td className="py-2 pr-3">
                              <span
                                className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                  s.passed
                                    ? "bg-success-container text-on-success-container border-light-secondary"
                                    : "bg-light-error-container text-light-on-error-container border-light-error"
                                }`}
                              >
                                {s.passed ? "PASS" : "FAIL"}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-[11px]">
                              {s.missing_fields_actual.length > 0 && (
                                <div>Missing: {s.missing_fields_actual.join(", ")}</div>
                              )}
                              {s.conflicting_fields_actual.length > 0 && (
                                <div>Conflicts: {s.conflicting_fields_actual.join(", ")}</div>
                              )}
                              {s.missing_fields_actual.length === 0 &&
                                s.conflicting_fields_actual.length === 0 &&
                                "—"}
                            </td>
                            <td className="py-2 text-[11px]">
                              {s.document_outcome === "complete"
                                ? `Complete (${s.identified_documents.length} mandatory docs)`
                                : s.document_outcome}
                            </td>
                          </tr>
                        )),
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* G. LIMITATIONS */}
            <section className="rounded border border-warning/50 bg-warning-container/35 p-5 flex flex-col gap-2">
              <h2 className="font-headline text-lg font-semibold text-on-warning-container">
                Evaluation Scope &amp; Limitations
              </h2>
              <ul className="list-disc list-inside text-xs text-navy flex flex-col gap-1">
                {report.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
