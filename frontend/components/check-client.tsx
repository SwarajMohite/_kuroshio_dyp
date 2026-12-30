"use client";

import { useEffect, useMemo, useState } from "react";
import {
  clarifyEligibility,
  evaluateEligibility,
  fetchEligibilityQuestions,
  fetchPersonas,
} from "../lib/api";
import type {
  CitizenProfileInput,
  ClarificationAnswer,
  ConflictHistoryEntry,
  EligibilityQuestion,
  EligibilityResponse,
  FieldConflict,
  Persona,
  PersonaScalar,
  ResolvedConflictInput,
} from "../lib/types";
import { CheckResults } from "./check-results";

const STEP_DEFINITIONS = [
  { step: 1, title: "Basic Information", subtitle: "Name, age, gender, citizenship & state" },
  { step: 2, title: "Family & Financial", subtitle: "Annual income, tax & household status" },
  { step: 3, title: "Occupation & Land", subtitle: "Farming, landholding & enterprise plans" },
  { step: 4, title: "Education Details", subtitle: "Student status, course level & category" },
  { step: 5, title: "Housing & Health", subtitle: "Roof ownership, electricity & PM-JAY pathway" },
  { step: 6, title: "Review & Submit", subtitle: "Verify answers & resolve any conflicts" },
];

type ProfileFieldKey = keyof CitizenProfileInput;

function isQuestionVisible(
  q: EligibilityQuestion,
  profile: CitizenProfileInput,
  unknownFields: string[],
): boolean {
  if (!q.depends_on) return true;
  const depField = q.depends_on.field as ProfileFieldKey;
  if (unknownFields.includes(depField)) return false;
  return profile[depField] === q.depends_on.value;
}

export function CheckClient() {
  const [questions, setQuestions] = useState<EligibilityQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionsError, setQuestionsError] = useState("");

  const [personas, setPersonas] = useState<Persona[]>([]);
  const [selectedPersonaId, setSelectedPersonaId] = useState("");
  const [demoPanelOpen, setDemoPanelOpen] = useState(false);

  const [step, setStep] = useState(1);
  const [profile, setProfile] = useState<CitizenProfileInput>({});
  const [unknownFields, setUnknownFields] = useState<string[]>([]);
  const [conflicts, setConflicts] = useState<FieldConflict[]>([]);
  const [highlightedFields, setHighlightedFields] = useState<string[]>([]);
  const [validationError, setValidationError] = useState("");

  // Optional conflict creation widget state (for manual conflict testing)
  const [conflictDraftField, setConflictDraftField] = useState<string | null>(null);
  const [conflictDraftValue, setConflictDraftValue] = useState("");
  const [conflictDraftSource, setConflictDraftSource] = useState("Document / Other Input");

  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState("");
  const [results, setResults] = useState<EligibilityResponse | null>(null);

  // Module 5 Clarification state
  const [clarifyOpen, setClarifyOpen] = useState(false);
  const [clarifyFocusFields, setClarifyFocusFields] = useState<string[]>([]);
  const [clarifyError, setClarifyError] = useState("");
  const [conflictHistory, setConflictHistory] = useState<ConflictHistoryEntry[]>([]);
  const [resolvedFieldsBanner, setResolvedFieldsBanner] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    fetchEligibilityQuestions()
      .then((res) => {
        if (active) setQuestions(res.items);
      })
      .catch((err: Error) => {
        if (active) setQuestionsError(err.message);
      })
      .finally(() => {
        if (active) setQuestionsLoading(false);
      });

    fetchPersonas()
      .then((res) => {
        if (active) setPersonas(res.items);
      })
      .catch(() => {
        // Demo persona selector is optional; keep silent if unavailable
      });

    return () => {
      active = false;
    };
  }, []);

  const visibleQuestionsForStep = useMemo(() => {
    return questions.filter(
      (q) => q.step === step && isQuestionVisible(q, profile, unknownFields),
    );
  }, [questions, step, profile, unknownFields]);

  const unresolvedConflicts = useMemo(
    () => conflicts.filter((c) => !c.resolved),
    [conflicts],
  );

  function setFieldValue(field: string, value: PersonaScalar | undefined) {
    setValidationError("");
    setProfile((prev) => {
      const next = { ...prev };
      if (value === undefined) {
        delete next[field as ProfileFieldKey];
      } else {
        (next as Record<string, PersonaScalar>)[field] = value;
      }
      return next;
    });
    if (value !== undefined) {
      setUnknownFields((prev) => prev.filter((item) => item !== field));
    }
  }

  function markFieldUnknown(field: string) {
    setValidationError("");
    setProfile((prev) => {
      const next = { ...prev };
      delete next[field as ProfileFieldKey];
      return next;
    });
    setUnknownFields((prev) => (prev.includes(field) ? prev : [...prev, field]));
    setConflicts((prev) => prev.filter((c) => c.field !== field));
  }

  function clearUnknown(field: string) {
    setUnknownFields((prev) => prev.filter((item) => item !== field));
  }

  function handleLoadPersona(personaId: string) {
    setSelectedPersonaId(personaId);
    setResults(null);
    setEvalError("");
    setValidationError("");
    setHighlightedFields([]);

    if (!personaId) return;
    const persona = personas.find((p) => p.id === personaId);
    if (!persona) return;

    const loadedProfile: CitizenProfileInput = {
      ...(persona.profile as CitizenProfileInput),
      full_name: persona.full_name,
    };
    setProfile(loadedProfile);
    setUnknownFields([...persona.unknown_fields]);
    setConflicts(
      persona.conflicting_fields.map((c) => ({
        field: c.field,
        entries: [
          { value: c.profile_value, source: c.profile_source },
          { value: c.document_value, source: c.document_source },
        ],
        profile_value: c.profile_value,
        profile_source: c.profile_source,
        document_value: c.document_value,
        document_source: c.document_source,
        resolved: false,
      })),
    );
    setStep(6);
  }

  function resolveConflict(field: string, chosenValue: PersonaScalar) {
    const nextProfile: CitizenProfileInput = {
      ...profile,
      [field]: chosenValue,
    };
    const nextUnknown = unknownFields.filter((f) => f !== field);
    const nextConflicts = conflicts.map((c) =>
      c.field === field
        ? { ...c, resolved: true, resolved_value: chosenValue }
        : c,
    );

    setProfile(nextProfile);
    setUnknownFields(nextUnknown);
    setConflicts(nextConflicts);

    if (results) {
      void submitEvaluation(nextProfile, nextUnknown, nextConflicts);
    }
  }

  function addManualConflict(q: EligibilityQuestion) {
    const currentVal = profile[q.field as ProfileFieldKey];
    if (currentVal === undefined) {
      setValidationError(`Enter a primary value for "${q.label}" before adding a conflicting value.`);
      return;
    }

    let parsedAlt: PersonaScalar = conflictDraftValue.trim();
    if (!parsedAlt) {
      setValidationError("Enter the conflicting value to record.");
      return;
    }
    if (q.input_type === "number") {
      const num = Number(parsedAlt);
      if (!Number.isFinite(num) || num < 0) {
        setValidationError("Conflicting numeric value must be 0 or greater.");
        return;
      }
      parsedAlt = q.field === "class_10_percentage" ? num : Math.round(num);
    } else if (q.input_type === "boolean") {
      if (parsedAlt !== "true" && parsedAlt !== "false") {
        setValidationError("Select Yes or No for the conflicting value.");
        return;
      }
      parsedAlt = parsedAlt === "true";
    }

    if (parsedAlt === currentVal) {
      setValidationError("Conflicting value must differ from your current answer.");
      return;
    }

    const newConflict: FieldConflict = {
      field: q.field,
      entries: [
        { value: currentVal as PersonaScalar, source: "Primary Answer" },
        { value: parsedAlt, source: conflictDraftSource.trim() || "Secondary Source" },
      ],
      resolved: false,
    };
    setConflicts((prev) => [
      ...prev.filter((c) => c.field !== q.field),
      newConflict,
    ]);
    setConflictDraftField(null);
    setConflictDraftValue("");
    setValidationError("");
  }

  function validateCurrentStep(): boolean {
    for (const q of visibleQuestionsForStep) {
      if (unknownFields.includes(q.field)) continue;
      const val = profile[q.field as ProfileFieldKey];
      if (val === undefined) continue;
      if (q.input_type === "number" && typeof val === "number") {
        if (q.min !== null && val < q.min) {
          setValidationError(`${q.label} must be at least ${q.min}.`);
          return false;
        }
        if (q.max !== null && val > q.max) {
          setValidationError(`${q.label} must be at most ${q.max}.`);
          return false;
        }
      }
    }
    setValidationError("");
    return true;
  }

  async function submitEvaluation(
    overrideProfile?: CitizenProfileInput,
    overrideUnknown?: string[],
    overrideConflicts?: FieldConflict[],
  ) {
    const activeProfile = overrideProfile ?? profile;
    const activeUnknown = overrideUnknown ?? unknownFields;
    const activeConflicts = overrideConflicts ?? conflicts;

    // Strip hidden conditional fields unless explicitly set or in unknownFields
    const cleanedProfile: CitizenProfileInput = { ...activeProfile };
    if (cleanedProfile.full_name !== undefined && !cleanedProfile.full_name.trim()) {
      delete cleanedProfile.full_name;
    }

    // Explicitly mark unanswered visible fields as unknown rather than omitting silently
    const allVisibleKnownOrUnknown = new Set([
      ...Object.keys(cleanedProfile),
      ...activeUnknown,
    ]);
    const derivedUnknown = [...activeUnknown];
    for (const q of questions) {
      if (
        isQuestionVisible(q, cleanedProfile, activeUnknown) &&
        !allVisibleKnownOrUnknown.has(q.field)
      ) {
        derivedUnknown.push(q.field);
      }
    }

    setEvaluating(true);
    setEvalError("");
    try {
      const response = await evaluateEligibility({
        profile: cleanedProfile,
        unknown_fields: Array.from(new Set(derivedUnknown)),
        conflicting_fields: activeConflicts,
      });
      setUnknownFields(Array.from(new Set(derivedUnknown)));
      setResults(response);
    } catch (err) {
      setEvalError(
        err instanceof Error
          ? err.message
          : "Could not evaluate eligibility. Ensure the FastAPI backend is running.",
      );
    } finally {
      setEvaluating(false);
    }
  }

  async function handleSubmitClarifications(
    answers: ClarificationAnswer[],
    resolvedConflicts: ResolvedConflictInput[],
  ) {
    setEvaluating(true);
    setClarifyError("");
    try {
      const cleanedProfile: CitizenProfileInput = { ...profile };
      if (cleanedProfile.full_name !== undefined && !cleanedProfile.full_name.trim()) {
        delete cleanedProfile.full_name;
      }

      const res = await clarifyEligibility({
        profile: cleanedProfile,
        unknown_fields: unknownFields,
        conflicting_fields: conflicts,
        answers,
        resolved_conflicts: resolvedConflicts,
      });

      setProfile({
        ...(res.updated_profile as CitizenProfileInput),
        ...(cleanedProfile.full_name ? { full_name: cleanedProfile.full_name } : {}),
      });
      setUnknownFields(res.unknown_fields);
      setConflictHistory(res.conflict_history);
      setConflicts((prev) =>
        prev.map((c) => {
          const hist = res.conflict_history.find((h) => h.field === c.field);
          if (!hist) return c;
          return {
            ...c,
            entries: hist.entries,
            resolved: hist.resolved,
            resolved_value: hist.resolved_value,
            resolved_at: hist.resolved_at,
            resolution_source: hist.resolution_source,
          };
        }),
      );
      setResolvedFieldsBanner(res.resolved_fields);
      setResults(res.evaluation);
      if (res.remaining_question_count === 0) {
        setClarifyOpen(false);
      }
    } catch (err) {
      setClarifyError(
        err instanceof Error
          ? err.message
          : "Could not apply clarifications.",
      );
    } finally {
      setEvaluating(false);
    }
  }

  function handleOpenClarify(fields: string[]) {
    setClarifyFocusFields(fields);
    setClarifyError("");
    setClarifyOpen(true);
  }

  function handleStartOver() {
    setProfile({});
    setUnknownFields([]);
    setConflicts([]);
    setConflictHistory([]);
    setResolvedFieldsBanner([]);
    setClarifyOpen(false);
    setClarifyFocusFields([]);
    setClarifyError("");
    setHighlightedFields([]);
    setSelectedPersonaId("");
    setResults(null);
    setEvalError("");
    setValidationError("");
    setStep(1);
  }

  const activePersona = personas.find((p) => p.id === selectedPersonaId);

  return (
    <main className="flex-1 bg-gov-light py-6 sm:py-8">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-6">
        {/* Hero Header */}
        <section className="no-print sevarth-page-header p-5 sm:p-6 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-navy to-gov-primary text-white flex items-center justify-center shrink-0 shadow-xs">
                <span className="material-symbols-outlined text-[22px] text-gov-teal" aria-hidden="true">
                  fact_check
                </span>
              </span>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-navy tracking-tight">
                Check Scheme Eligibility
              </h1>
            </div>
            <button
              type="button"
              onClick={() => setDemoPanelOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-navy hover:border-gov-primary hover:text-gov-primary shadow-xs transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                science
              </span>
              <span>
                {demoPanelOpen ? "Hide Demo Personas" : "Load Sample Persona"}
              </span>
            </button>
          </div>
          <p className="text-sm text-slate-600 max-w-3xl leading-relaxed sm:pl-14">
            Answer simple questions at your own pace. If you are unsure about any detail, select{" "}
            <strong className="text-navy">Not sure / I don&apos;t know</strong>—you will never be forced to guess.
          </p>
        </section>

        {/* Optional Demo Persona Selector (for testing/evaluation) */}
        {demoPanelOpen && (
          <section
            aria-label="Demo Persona Loader"
            className="no-print rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(10,37,64,0.03)] flex flex-col gap-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-navy">
                  Testing &amp; Demo: Synthetic Citizen Personas
                </h2>
                <p className="text-xs text-gov-text">
                  Optional test tool. Loads fictional profile fields, unknown fields, and conflicts without modifying rules.
                </p>
              </div>
              <select
                aria-label="Select synthetic persona"
                value={selectedPersonaId}
                onChange={(e) => handleLoadPersona(e.target.value)}
                className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-sm text-navy sm:min-w-[300px]"
              >
                <option value="">-- Choose a synthetic persona --</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.category.replace("_", " ")} — {p.scenario})
                  </option>
                ))}
              </select>
            </div>
            {activePersona && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-navy flex flex-col gap-1">
                <strong>{activePersona.name}:</strong>
                <span>{activePersona.description}</span>
                <span>
                  Unknown fields:{" "}
                  {activePersona.unknown_fields.length > 0
                    ? activePersona.unknown_fields.join(", ")
                    : "None"}{" "}
                  • Conflicts:{" "}
                  {activePersona.conflicting_fields.length > 0
                    ? activePersona.conflicting_fields.map((c) => c.field).join(", ")
                    : "None"}
                </span>
              </div>
            )}
          </section>
        )}

        {questionsLoading ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-8 shadow-[0_1px_2px_rgba(10,37,64,0.03)] text-center text-sm text-gov-text">
            Loading eligibility questionnaire...
          </div>
        ) : questionsError ? (
          <div
            role="alert"
            className="rounded border border-light-error bg-light-error-container p-5 text-sm text-light-on-error-container"
          >
            <strong>Could not load eligibility questions:</strong> {questionsError}
          </div>
        ) : results ? (
          <CheckResults
            response={results}
            profile={profile}
            questions={questions}
            conflicts={conflicts}
            conflictHistory={conflictHistory}
            resolvedFieldsBanner={resolvedFieldsBanner}
            clarifyOpen={clarifyOpen}
            clarifyFocusFields={clarifyFocusFields}
            clarifyError={clarifyError}
            personaDocuments={activePersona?.documents_held ?? []}
            busy={evaluating}
            onEditAnswers={() => {
              setResults(null);
              setStep(1);
            }}
            onOpenClarify={handleOpenClarify}
            onCloseClarify={() => setClarifyOpen(false)}
            onSubmitClarifications={(answers, resolved) =>
              void handleSubmitClarifications(answers, resolved)
            }
            onResolveConflict={(field, val) =>
              void handleSubmitClarifications(
                [],
                [{ field, selected_value: val, resolution_source: "Citizen Confirmation" }],
              )
            }
            onStartOver={handleStartOver}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {/* Step Progress Indicator */}
            <nav aria-label="Questionnaire steps" className="rounded-2xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {STEP_DEFINITIONS.map((s) => {
                  const isCurrent = step === s.step;
                  const isDone = step > s.step;
                  return (
                    <button
                      key={s.step}
                      type="button"
                      onClick={() => {
                        if (validateCurrentStep()) setStep(s.step);
                      }}
                      className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                        isCurrent
                          ? "border-gov-primary bg-gov-sky text-navy shadow-xs"
                          : isDone
                            ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                            : "border-slate-200/80 bg-slate-50/60 text-slate-600 hover:border-gov-primary/40 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider mb-0.5">
                        <span
                          className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] ${
                            isCurrent
                              ? "bg-gov-primary text-white"
                              : isDone
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {isDone ? "✓" : s.step}
                        </span>
                        <span>Step {s.step}</span>
                      </div>
                      <div className="text-xs font-semibold truncate">{s.title}</div>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Step Form Card */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-7 shadow-xs flex flex-col gap-5">
              <div className="border-b border-gov-grey pb-3">
                <h2 className="font-headline text-xl font-semibold text-navy">
                  Step {step} of {STEP_DEFINITIONS.length}:{" "}
                  {STEP_DEFINITIONS[step - 1].title}
                </h2>
                <p className="text-xs text-gov-text mt-0.5">
                  {STEP_DEFINITIONS[step - 1].subtitle}
                </p>
              </div>

              {validationError && (
                <div
                  role="alert"
                  className="rounded border border-light-error bg-light-error-container p-3 text-xs font-medium text-light-on-error-container"
                >
                  {validationError}
                </div>
              )}

              {evalError && (
                <div
                  role="alert"
                  className="rounded border border-light-error bg-light-error-container p-3 text-xs font-medium text-light-on-error-container"
                >
                  {evalError}
                </div>
              )}

              {step === 1 && (
                <div className="rounded border border-gov-grey bg-gov-light/40 p-4 flex flex-col gap-2">
                  <label htmlFor="q-full-name" className="text-sm font-semibold text-navy">
                    Full Name <span className="text-xs font-normal text-gov-text">(optional — not required for eligibility)</span>
                  </label>
                  <input
                    id="q-full-name"
                    type="text"
                    value={profile.full_name ?? ""}
                    onChange={(e) =>
                      setFieldValue(
                        "full_name",
                        e.target.value ? e.target.value : undefined,
                      )
                    }
                    placeholder="e.g. Asha Deshmukh"
                    className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-sm text-navy"
                  />
                </div>
              )}

              {step <= 5 ? (
                <div className="flex flex-col gap-4">
                  {visibleQuestionsForStep.map((q) => {
                    const isUnknown = unknownFields.includes(q.field);
                    const currentVal = profile[q.field as ProfileFieldKey];
                    const activeConflict = conflicts.find(
                      (c) => c.field === q.field && !c.resolved,
                    );
                    const isHighlighted = highlightedFields.includes(q.field);

                    return (
                      <div
                        key={q.field}
                        className={`rounded border p-4 flex flex-col gap-3 ${
                          activeConflict
                            ? "border-light-error bg-light-error-container/20"
                            : isHighlighted
                              ? "border-gov-primary bg-gov-sky/15"
                              : "border-gov-grey bg-light-surface"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`q-${q.field}`}
                              className="text-sm font-semibold text-navy"
                            >
                              {q.question}
                            </label>
                            {q.help_text && (
                              <span className="text-xs text-gov-text">
                                {q.help_text}
                              </span>
                            )}
                          </div>
                          {currentVal !== undefined && !activeConflict && (
                            <button
                              type="button"
                              onClick={() => {
                                setConflictDraftField(
                                  conflictDraftField === q.field ? null : q.field,
                                );
                                setConflictDraftValue("");
                              }}
                              className="text-[11px] font-medium text-gov-primary hover:underline cursor-pointer"
                            >
                              {conflictDraftField === q.field
                                ? "Cancel conflict"
                                : "+ Report conflicting value"}
                            </button>
                          )}
                        </div>

                        {q.input_type === "boolean" ? (
                          <div className="flex flex-wrap gap-2">
                            {[
                              { label: "Yes", val: true },
                              { label: "No", val: false },
                            ].map((opt) => {
                              const selected = !isUnknown && currentVal === opt.val;
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => setFieldValue(q.field, opt.val)}
                                  className={`px-4 py-2 rounded border text-sm font-semibold cursor-pointer ${
                                    selected
                                      ? "border-gov-primary bg-gov-primary text-on-gov-primary"
                                      : "border-gov-grey bg-light-surface text-navy hover:border-gov-primary"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              aria-pressed={isUnknown}
                              onClick={() => markFieldUnknown(q.field)}
                              className={`px-4 py-2 rounded border text-sm font-semibold cursor-pointer ${
                                isUnknown
                                  ? "border-warning bg-warning-container text-on-warning-container"
                                  : "border-gov-grey bg-gov-light text-gov-text hover:border-gov-primary"
                              }`}
                            >
                              Not sure / I don&apos;t know
                            </button>
                          </div>
                        ) : q.input_type === "select" ? (
                          <div className="flex flex-col sm:flex-row gap-2">
                            <select
                              id={`q-${q.field}`}
                              value={isUnknown ? "" : String(currentVal ?? "")}
                              onChange={(e) => {
                                const v = e.target.value;
                                if (!v) {
                                  setFieldValue(q.field, undefined);
                                } else {
                                  setFieldValue(q.field, v);
                                }
                              }}
                              className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-sm text-navy"
                            >
                              <option value="">-- Select an option --</option>
                              {q.options.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-pressed={isUnknown}
                              onClick={() =>
                                isUnknown
                                  ? clearUnknown(q.field)
                                  : markFieldUnknown(q.field)
                              }
                              className={`px-3.5 h-10 rounded border text-xs font-semibold cursor-pointer shrink-0 ${
                                isUnknown
                                  ? "border-warning bg-warning-container text-on-warning-container"
                                  : "border-gov-grey bg-gov-light text-gov-text hover:border-gov-primary"
                              }`}
                            >
                              Not sure / I don&apos;t know
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id={`q-${q.field}`}
                              type="number"
                              min={q.min ?? 0}
                              max={q.max ?? undefined}
                              step={q.field === "class_10_percentage" ? "0.1" : "1"}
                              value={
                                isUnknown || currentVal === undefined
                                  ? ""
                                  : String(currentVal)
                              }
                              placeholder={q.placeholder ?? ""}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === "") {
                                  setFieldValue(q.field, undefined);
                                  return;
                                }
                                const num = Number(raw);
                                if (!Number.isFinite(num)) return;
                                setFieldValue(
                                  q.field,
                                  q.field === "class_10_percentage"
                                    ? num
                                    : Math.trunc(num),
                                );
                              }}
                              className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-sm text-navy"
                            />
                            <button
                              type="button"
                              aria-pressed={isUnknown}
                              onClick={() =>
                                isUnknown
                                  ? clearUnknown(q.field)
                                  : markFieldUnknown(q.field)
                              }
                              className={`px-3.5 h-10 rounded border text-xs font-semibold cursor-pointer shrink-0 ${
                                isUnknown
                                  ? "border-warning bg-warning-container text-on-warning-container"
                                  : "border-gov-grey bg-gov-light text-gov-text hover:border-gov-primary"
                              }`}
                            >
                              Not sure / I don&apos;t know
                            </button>
                          </div>
                        )}

                        {activeConflict && (
                          <div className="rounded border border-light-error/60 bg-light-surface p-3 text-xs flex flex-col gap-2">
                            <strong className="text-light-on-error-container">
                              Unresolved conflict for {q.label}:
                            </strong>
                            <div className="flex flex-wrap gap-2">
                              {activeConflict.entries.map((entry, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => resolveConflict(q.field, entry.value)}
                                  className="px-2.5 py-1 rounded border border-gov-primary bg-gov-light hover:bg-gov-primary hover:text-on-gov-primary text-xs font-semibold text-navy cursor-pointer"
                                >
                                  Confirm {String(entry.value)} ({entry.source})
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {conflictDraftField === q.field && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                            <div className="flex-1 flex flex-col gap-1">
                              <label className="text-[11px] font-semibold text-navy">
                                Conflicting value
                              </label>
                              {q.input_type === "boolean" ? (
                                <select
                                  value={conflictDraftValue}
                                  onChange={(e) => setConflictDraftValue(e.target.value)}
                                  className="h-9 px-2 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
                                >
                                  <option value="">-- Select --</option>
                                  <option value="true">Yes</option>
                                  <option value="false">No</option>
                                </select>
                              ) : q.input_type === "select" ? (
                                <select
                                  value={conflictDraftValue}
                                  onChange={(e) => setConflictDraftValue(e.target.value)}
                                  className="h-9 px-2 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
                                >
                                  <option value="">-- Select --</option>
                                  {q.options.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="number"
                                  value={conflictDraftValue}
                                  onChange={(e) => setConflictDraftValue(e.target.value)}
                                  placeholder="Enter conflicting number"
                                  className="h-9 px-2 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
                                />
                              )}
                            </div>
                            <div className="flex-1 flex flex-col gap-1">
                              <label className="text-[11px] font-semibold text-navy">
                                Source
                              </label>
                              <input
                                type="text"
                                value={conflictDraftSource}
                                onChange={(e) => setConflictDraftSource(e.target.value)}
                                className="h-9 px-2 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => addManualConflict(q)}
                              className="h-9 px-3 rounded bg-navy text-on-navy text-xs font-semibold cursor-pointer"
                            >
                              Save Conflict
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Step 6: Review & Resolve Conflicts */
                <div className="flex flex-col gap-5">
                  {unresolvedConflicts.length > 0 && (
                    <div className="rounded border border-light-error bg-light-error-container/35 p-4 flex flex-col gap-3">
                      <strong className="text-sm text-light-on-error-container">
                        Unresolved Conflicting Fields ({unresolvedConflicts.length})
                      </strong>
                      <p className="text-xs text-gov-text">
                        You can confirm the accurate value below before submitting, or submit with conflicts preserved to see how each scheme is affected.
                      </p>
                      {unresolvedConflicts.map((c) => (
                        <div
                          key={c.field}
                          className="rounded-xl border border-slate-200/90 bg-white p-3 flex flex-col gap-2"
                        >
                          <div className="text-xs font-semibold text-navy">
                            Field: <code>{c.field}</code>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {c.entries.map((entry, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => resolveConflict(c.field, entry.value)}
                                className="px-3 py-1.5 rounded border border-gov-primary bg-gov-light hover:bg-gov-primary hover:text-on-gov-primary text-xs font-semibold text-navy cursor-pointer"
                              >
                                Confirm {String(entry.value)} ({entry.source})
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded border border-gov-grey p-4 flex flex-col gap-2">
                      <h3 className="text-sm font-semibold text-navy">
                        Answered Fields
                      </h3>
                      {Object.keys(profile).length === 0 ? (
                        <p className="text-xs text-gov-text">No answers entered yet.</p>
                      ) : (
                        <dl className="flex flex-col gap-1.5 text-xs">
                          {Object.entries(profile).map(([key, val]) => (
                            <div
                              key={key}
                              className="flex items-center justify-between gap-2 border-b border-gov-grey/50 pb-1"
                            >
                              <dt className="font-medium text-navy">{key}</dt>
                              <dd className="text-gov-text font-semibold">
                                {typeof val === "boolean"
                                  ? val
                                    ? "Yes"
                                    : "No"
                                  : String(val)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>

                    <div className="rounded border border-gov-grey p-4 flex flex-col gap-2">
                      <h3 className="text-sm font-semibold text-navy">
                        Marked Unknown (&quot;Not sure&quot;)
                      </h3>
                      {unknownFields.length === 0 ? (
                        <p className="text-xs text-gov-text">
                          No fields explicitly marked unknown. (Unanswered visible questions will also be treated as unknown on evaluation.)
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {unknownFields.map((field) => (
                            <span
                              key={field}
                              className="px-2.5 py-1 rounded bg-warning-container text-on-warning-container text-xs font-medium"
                            >
                              {field}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Navigation Footer */}
              <div className="pt-4 border-t border-gov-grey flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={step === 1 || evaluating}
                  onClick={() => setStep((prev) => Math.max(1, prev - 1))}
                  className="px-4 py-2.5 rounded-xl border border-slate-200/90 bg-white text-navy hover:bg-gov-light text-sm font-semibold cursor-pointer disabled:opacity-40"
                >
                  ← Back
                </button>

                {step < STEP_DEFINITIONS.length ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (validateCurrentStep()) {
                        setStep((prev) =>
                          Math.min(STEP_DEFINITIONS.length, prev + 1),
                        );
                      }
                    }}
                    className="px-5 py-2.5 rounded-lg bg-gov-primary text-white hover:bg-navy shadow-xs transition-colors text-sm font-semibold cursor-pointer"
                  >
                    Next →
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={() => void submitEvaluation()}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-navy text-white hover:bg-gov-primary shadow-xs transition-colors text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-lg" aria-hidden="true">
                      search_check
                    </span>
                    <span>{evaluating ? "Evaluating..." : "Find My Schemes"}</span>
                  </button>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
