from __future__ import annotations

import copy
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .eligibility import evaluate_eligibility
from .eligibility_models import CitizenProfile, EligibilityRequest, EligibilityStatus, FieldConflict
from .evaluation_models import (
    DocumentChecklistMetrics,
    EligibilityMetrics,
    EvaluationRunRequest,
    EvaluationRunResponse,
    PerClassMetric,
    PersonaEvaluationResult,
    ReadinessEvaluationSummary,
    ScenarioEvaluationResult,
    UncertaintyMetrics,
)
from .followups import generate_followup_questions
from .personas import PERSONAS_PATH, PersonaDefinition
from .readiness import assess_readiness
from .roadmap import build_document_roadmap
from .roadmap_models import HeldDocumentInput, RoadmapRequest
from .scheme_rules import SchemeDefinition, get_structured_schemes


EVALUATION_FIXTURES_PATH = Path(__file__).resolve().parent / "evaluation_fixtures.json"
STATUS_CLASSES: tuple[EligibilityStatus, ...] = (
    "likely_eligible",
    "not_eligible",
    "incomplete",
    "conflicting",
)

EVALUATION_LIMITATIONS: tuple[str, ...] = (
    "Metrics are computed strictly against synthetic citizen personas, not real citizen records.",
    "Accuracy measures agreement between the deterministic engine and encoded synthetic test expectations.",
    "Results do not establish real-world government approval or rejection rates.",
    "Document readiness risk is a preparation check, not a statistical rejection probability.",
    "Official scheme rules and external verification portals (e.g. NHA SECC, state revenue offices) are outside offline deterministic rule coverage.",
)


def load_document_ground_truth(
    fixtures_path: Path | None = None,
) -> dict[str, dict[str, list[str]]]:
    """Load explicit expected mandatory document ground-truth fixtures."""
    target = fixtures_path or EVALUATION_FIXTURES_PATH
    if not target.is_file():
        return {}
    raw = json.loads(target.read_text(encoding="utf-8"))
    fixtures = raw.get("fixtures")
    if not isinstance(fixtures, dict):
        return {}
    return fixtures


def _pct(numerator: int, denominator: int) -> float | None:
    if denominator <= 0:
        return None
    return round(100.0 * numerator / denominator, 2)


def _load_raw_personas_safe(path: Path) -> list[dict[str, Any]]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError("Persona source file must contain a JSON array.")
    return copy.deepcopy(raw)


def run_evaluation(
    request: EvaluationRunRequest | None = None,
    personas_data: list[dict[str, Any]] | None = None,
    personas_path: Path | None = None,
    schemes: tuple[SchemeDefinition, ...] | list[SchemeDefinition] | None = None,
    fixtures_path: Path | None = None,
) -> EvaluationRunResponse:
    """Execute the production eligibility, follow-up, roadmap, and readiness engines against synthetic personas."""
    req = request or EvaluationRunRequest()
    target_schemes = tuple(schemes) if schemes is not None else get_structured_schemes()
    scheme_map = {s.id: s for s in target_schemes}
    doc_fixtures = load_document_ground_truth(fixtures_path)

    raw_personas = (
        copy.deepcopy(personas_data)
        if personas_data is not None
        else _load_raw_personas_safe(personas_path or PERSONAS_PATH)
    )

    # Validate explicit filter IDs against available personas and schemes
    available_persona_ids = {
        str(p.get("id")) for p in raw_personas if isinstance(p, dict) and p.get("id")
    }
    if req.persona_ids is not None:
        unknown_p = [pid for pid in req.persona_ids if pid not in available_persona_ids]
        if unknown_p:
            raise ValueError(f"Unknown persona_id(s): {', '.join(unknown_p)}.")
        selected_persona_ids = set(req.persona_ids)
        raw_personas = [
            p for p in raw_personas if isinstance(p, dict) and p.get("id") in selected_persona_ids
        ]

    if req.scheme_ids is not None:
        unknown_s = [sid for sid in req.scheme_ids if sid not in scheme_map]
        if unknown_s:
            raise ValueError(f"Unknown scheme_id(s): {', '.join(unknown_s)}.")
        selected_scheme_ids = set(req.scheme_ids)
    else:
        selected_scheme_ids = None

    # Initialize 4x4 confusion matrix
    confusion_matrix: dict[str, dict[str, int]] = {
        expected: {actual: 0 for actual in STATUS_CLASSES}
        for expected in STATUS_CLASSES
    }

    total_scenarios = 0
    correct_classifications = 0
    incorrect_classifications = 0

    incomplete_scenarios = 0
    correctly_identified_incomplete = 0
    conflicting_scenarios = 0
    correctly_identified_conflicting = 0
    expected_missing_total = 0
    correctly_detected_missing = 0
    expected_conflicts_total = 0
    correctly_detected_conflicts = 0
    total_followups_generated = 0
    duplicate_followups_generated = 0

    doc_evaluated_pairs = 0
    total_expected_docs = 0
    total_identified_docs = 0
    correctly_identified_docs = 0
    missing_from_roadmap_count = 0
    extra_mandatory_count = 0

    readiness_schemes_assessed = 0
    low_risk = 0
    medium_risk = 0
    high_risk = 0
    not_app_risk = 0
    readiness_scores: list[int] = []

    errors_and_inconsistencies: list[str] = []
    failed_scenarios: list[ScenarioEvaluationResult] = []
    persona_results: list[PersonaEvaluationResult] = []

    for idx, raw_item in enumerate(raw_personas):
        if not isinstance(raw_item, dict):
            errors_and_inconsistencies.append(
                f"Persona record at index {idx} is not a JSON object."
            )
            continue

        pid = str(raw_item.get("id") or f"persona_idx_{idx}")
        pname = str(raw_item.get("name") or pid)
        pcat = str(raw_item.get("category") or "unknown")
        pscen = str(raw_item.get("scenario") or "unknown")
        persona_errors: list[str] = []
        scenario_results: list[ScenarioEvaluationResult] = []

        # Validate persona structure safely without aborting the run on one bad record
        try:
            persona = PersonaDefinition.model_validate(raw_item)
        except Exception as exc:
            msg = f"Persona '{pid}' failed validation: {exc}"
            errors_and_inconsistencies.append(msg)
            persona_errors.append(msg)
            persona_results.append(
                PersonaEvaluationResult(
                    persona_id=pid,
                    persona_name=pname,
                    category=pcat,
                    scenario=pscen,
                    scenarios_evaluated=0,
                    scenarios_passed=0,
                    followup_questions_count=0,
                    duplicate_questions_count=0,
                    errors=persona_errors,
                    scenario_results=[],
                )
            )
            continue

        # Run Module 4 eligibility engine on isolated deep copy
        elig_req = EligibilityRequest(
            profile=CitizenProfile.model_validate(
                {**copy.deepcopy(persona.profile), "full_name": persona.full_name}
            ),
            unknown_fields=list(persona.unknown_fields),
            conflicting_fields=[
                FieldConflict(
                    field=c.field,
                    profile_value=c.profile_value,
                    profile_source=c.profile_source,
                    document_value=c.document_value,
                    document_source=c.document_source,
                )
                for c in persona.conflicting_fields
            ],
            scheme_ids=list(selected_scheme_ids) if selected_scheme_ids else None,
        )
        elig_res = evaluate_eligibility(elig_req, schemes=target_schemes)
        elig_by_scheme = {r.scheme_id: r for r in elig_res.results}

        # Run Module 5 follow-up generation & check duplication
        followups = generate_followup_questions(elig_res, elig_req)
        followup_fields = [q.field for q in followups]
        dup_count = len(followup_fields) - len(set(followup_fields))
        total_followups_generated += len(followups)
        duplicate_followups_generated += dup_count

        # Compare expected scenarios
        evaluated_count = 0
        passed_count = 0
        applicable_scheme_ids_for_persona: list[str] = []

        for expected in persona.expected_scenarios:
            if selected_scheme_ids is not None and expected.scheme_id not in selected_scheme_ids:
                continue

            if expected.scheme_id not in scheme_map:
                msg = f"Persona '{persona.id}' expected scenario references unknown scheme '{expected.scheme_id}'."
                errors_and_inconsistencies.append(msg)
                persona_errors.append(msg)
                continue

            actual = elig_by_scheme.get(expected.scheme_id)
            if actual is None:
                msg = f"Scheme '{expected.scheme_id}' was not returned by eligibility engine for persona '{persona.id}'."
                errors_and_inconsistencies.append(msg)
                persona_errors.append(msg)
                continue

            applicable_scheme_ids_for_persona.append(expected.scheme_id)
            evaluated_count += 1
            total_scenarios += 1

            is_match = actual.status == expected.expected_status
            if is_match:
                correct_classifications += 1
                passed_count += 1
            else:
                incorrect_classifications += 1
                errors_and_inconsistencies.append(
                    f"Classification mismatch for '{persona.id}' on '{expected.scheme_id}': "
                    f"expected '{expected.expected_status}', actual '{actual.status}'."
                )

            if expected.expected_status in confusion_matrix and actual.status in confusion_matrix[expected.expected_status]:
                confusion_matrix[expected.expected_status][actual.status] += 1

            actual_missing = sorted(c.field for c in actual.missing_conditions)
            actual_conflicts = sorted(c.field for c in actual.conflicting_conditions)

            if expected.expected_status == "incomplete":
                incomplete_scenarios += 1
                if actual.status == "incomplete":
                    correctly_identified_incomplete += 1
            if expected.expected_status == "conflicting":
                conflicting_scenarios += 1
                if actual.status == "conflicting":
                    correctly_identified_conflicting += 1

            exp_miss_set = set(expected.missing_fields)
            act_miss_set = set(actual_missing)
            expected_missing_total += len(exp_miss_set)
            correctly_detected_missing += len(exp_miss_set & act_miss_set)

            exp_conf_set = set(expected.conflicting_fields)
            act_conf_set = set(actual_conflicts)
            expected_conflicts_total += len(exp_conf_set)
            correctly_detected_conflicts += len(exp_conf_set & act_conf_set)

            # Document checklist completeness for this persona-scheme pair (Module 6)
            expected_docs = list(doc_fixtures.get(persona.id, {}).get(expected.scheme_id, []))
            identified_docs: list[str] = []
            missing_docs_from_roadmap: list[str] = []
            extra_docs_in_roadmap: list[str] = []
            doc_outcome: str = "not_evaluated"

            if req.include_document_metrics and expected.scheme_id in doc_fixtures.get(persona.id, {}):
                roadmap_res = build_document_roadmap(
                    RoadmapRequest(
                        scheme_ids=[expected.scheme_id],
                        profile=elig_req.profile,
                        documents_held=[
                            HeldDocumentInput(
                                document_id=d.id,
                                document_name=d.name,
                                status="held" if d.confirmed else "uploaded",
                                confirmed=d.confirmed,
                                expiry_date=d.expires,
                                name_on_document=d.name_on_document,
                                notes=d.note,
                            )
                            for d in persona.documents_held
                        ],
                    ),
                    schemes=target_schemes,
                )
                identified_docs = sorted(
                    d.document_id
                    for d in roadmap_res.documents
                    if d.required_status == "mandatory" or d.applicability == "applicable"
                )
                exp_doc_set = set(expected_docs)
                id_doc_set = set(identified_docs)

                missing_docs_from_roadmap = sorted(exp_doc_set - id_doc_set)
                extra_docs_in_roadmap = sorted(id_doc_set - exp_doc_set)

                doc_evaluated_pairs += 1
                total_expected_docs += len(exp_doc_set)
                total_identified_docs += len(id_doc_set)
                correctly_identified_docs += len(exp_doc_set & id_doc_set)
                missing_from_roadmap_count += len(missing_docs_from_roadmap)
                extra_mandatory_count += len(extra_docs_in_roadmap)
                doc_outcome = (
                    "complete"
                    if not missing_docs_from_roadmap and not extra_docs_in_roadmap
                    else "incomplete"
                )

            scen_res = ScenarioEvaluationResult(
                persona_id=persona.id,
                persona_name=persona.name,
                scheme_id=expected.scheme_id,
                scheme_name=actual.scheme_name,
                expected_status=expected.expected_status,
                actual_status=actual.status,
                passed=is_match,
                missing_fields_expected=sorted(expected.missing_fields),
                missing_fields_actual=actual_missing,
                conflicting_fields_expected=sorted(expected.conflicting_fields),
                conflicting_fields_actual=actual_conflicts,
                expected_documents=sorted(expected_docs),
                identified_documents=identified_docs,
                missing_from_roadmap=missing_docs_from_roadmap,
                extra_in_roadmap=extra_docs_in_roadmap,
                document_outcome=doc_outcome,  # type: ignore[arg-type]
            )
            scenario_results.append(scen_res)
            if not is_match:
                failed_scenarios.append(scen_res)

        # Run Module 7 readiness assessment for persona's applicable schemes
        readiness_risk: str | None = None
        readiness_score: int | None = None
        if req.include_readiness_metrics and applicable_scheme_ids_for_persona:
            readiness_res = assess_readiness(
                request=_build_readiness_request(
                    persona,
                    elig_req.profile,
                    applicable_scheme_ids_for_persona,
                    {s.scheme_id: s.status for s in elig_res.results},
                ),
                schemes=target_schemes,
            )
            readiness_risk = readiness_res.summary.overall_risk_level
            readiness_score = readiness_res.summary.overall_readiness_score
            for sr in readiness_res.schemes:
                readiness_schemes_assessed += 1
                if sr.risk_level == "LOW":
                    low_risk += 1
                elif sr.risk_level == "MEDIUM":
                    medium_risk += 1
                elif sr.risk_level == "HIGH":
                    high_risk += 1
                else:
                    not_app_risk += 1
                if sr.readiness_score is not None:
                    readiness_scores.append(sr.readiness_score)

        persona_results.append(
            PersonaEvaluationResult(
                persona_id=persona.id,
                persona_name=persona.name,
                category=persona.category,
                scenario=persona.scenario,
                scenarios_evaluated=evaluated_count,
                scenarios_passed=passed_count,
                followup_questions_count=len(followups),
                duplicate_questions_count=dup_count,
                readiness_overall_risk=readiness_risk,
                readiness_overall_score=readiness_score,
                errors=persona_errors,
                scenario_results=scenario_results,
            )
        )

    # Calculate per-class precision, recall, F1, and macro averages safely
    per_class_metrics: list[PerClassMetric] = []
    prec_vals: list[float] = []
    rec_vals: list[float] = []
    f1_vals: list[float] = []

    for cls in STATUS_CLASSES:
        tp = confusion_matrix[cls][cls]
        fn = sum(confusion_matrix[cls][other] for other in STATUS_CLASSES if other != cls)
        fp = sum(confusion_matrix[other][cls] for other in STATUS_CLASSES if other != cls)
        support = tp + fn

        precision = _pct(tp, tp + fp)
        recall = _pct(tp, tp + fn)
        if precision is not None and recall is not None and (precision + recall) > 0:
            f1: float | None = round(2.0 * precision * recall / (precision + recall), 2)
        elif support > 0 and tp == 0:
            f1 = 0.0
        else:
            f1 = None

        if precision is not None:
            prec_vals.append(precision)
        if recall is not None:
            rec_vals.append(recall)
        if f1 is not None:
            f1_vals.append(f1)

        per_class_metrics.append(
            PerClassMetric(
                status=cls,
                support=support,
                tp=tp,
                fp=fp,
                fn=fn,
                precision_pct=precision,
                recall_pct=recall,
                f1_pct=f1,
            )
        )

    eligibility_metrics = EligibilityMetrics(
        total_scenarios=total_scenarios,
        correct_classifications=correct_classifications,
        incorrect_classifications=incorrect_classifications,
        accuracy_pct=_pct(correct_classifications, total_scenarios),
        macro_precision_pct=round(sum(prec_vals) / len(prec_vals), 2) if prec_vals else None,
        macro_recall_pct=round(sum(rec_vals) / len(rec_vals), 2) if rec_vals else None,
        macro_f1_pct=round(sum(f1_vals) / len(f1_vals), 2) if f1_vals else None,
        per_class=per_class_metrics,
    )

    uncertainty_metrics = UncertaintyMetrics(
        incomplete_scenarios=incomplete_scenarios,
        correctly_identified_incomplete=correctly_identified_incomplete,
        conflicting_scenarios=conflicting_scenarios,
        correctly_identified_conflicting=correctly_identified_conflicting,
        expected_missing_fields_total=expected_missing_total,
        correctly_detected_missing_fields=correctly_detected_missing,
        missing_field_detection_rate_pct=_pct(
            correctly_detected_missing, expected_missing_total
        ),
        expected_conflicts_total=expected_conflicts_total,
        correctly_detected_conflicts=correctly_detected_conflicts,
        conflict_detection_rate_pct=_pct(
            correctly_detected_conflicts, expected_conflicts_total
        ),
        total_followup_questions_generated=total_followups_generated,
        duplicate_followup_questions_generated=duplicate_followups_generated,
        question_duplication_rate_pct=_pct(
            duplicate_followups_generated, total_followups_generated
        ),
    )

    document_metrics = DocumentChecklistMetrics(
        evaluated_pairs=doc_evaluated_pairs,
        total_expected_documents=total_expected_docs,
        total_identified_mandatory_documents=total_identified_docs,
        correctly_identified_documents=correctly_identified_docs,
        missing_from_roadmap_count=missing_from_roadmap_count,
        extra_mandatory_count=extra_mandatory_count,
        document_completeness_pct=_pct(correctly_identified_docs, total_expected_docs),
        document_precision_pct=_pct(correctly_identified_docs, total_identified_docs),
    )

    avg_readiness = (
        round(sum(readiness_scores) / len(readiness_scores), 2)
        if readiness_scores
        else None
    )
    readiness_summary = ReadinessEvaluationSummary(
        assessed=req.include_readiness_metrics,
        total_schemes_assessed=readiness_schemes_assessed,
        low_risk_count=low_risk,
        medium_risk_count=medium_risk,
        high_risk_count=high_risk,
        not_applicable_count=not_app_risk,
        average_readiness_score_pct=avg_readiness,
        note=(
            "Persona documents_held fixtures do not claim government verification (verified=None), "
            "so readiness conservatively flags held-but-unverified documents as MEDIUM/HIGH attention items, distinct from document checklist completeness."
        ),
    )

    return EvaluationRunResponse(
        run_id=f"eval_{uuid.uuid4().hex[:12]}",
        generated_at=datetime.now(timezone.utc),
        total_personas=len(persona_results),
        total_scenarios=total_scenarios,
        eligibility_metrics=eligibility_metrics,
        confusion_matrix=confusion_matrix,
        uncertainty_metrics=uncertainty_metrics,
        document_metrics=document_metrics,
        readiness_summary=readiness_summary,
        errors_and_inconsistencies=errors_and_inconsistencies,
        failed_scenarios=failed_scenarios,
        persona_results=persona_results,
        limitations=list(EVALUATION_LIMITATIONS),
    )


def _build_readiness_request(
    persona: PersonaDefinition,
    profile: CitizenProfile,
    scheme_ids: list[str],
    eligibility_statuses: dict[str, EligibilityStatus],
):
    from .readiness_models import ReadinessRequest

    return ReadinessRequest(
        scheme_ids=scheme_ids,
        profile=profile,
        eligibility_statuses=eligibility_statuses,
        documents_held=[
            HeldDocumentInput(
                document_id=d.id,
                document_name=d.name,
                status="held" if d.confirmed else "uploaded",
                confirmed=d.confirmed,
                expiry_date=d.expires,
                name_on_document=d.name_on_document,
                verified=None,
                notes=d.note,
            )
            for d in persona.documents_held
        ],
    )
