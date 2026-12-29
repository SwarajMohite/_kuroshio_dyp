from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .eligibility_models import EligibilityStatus


class EvaluationRunRequest(BaseModel):
    """Input options for POST /api/evaluation/run."""

    model_config = ConfigDict(extra="forbid")

    persona_ids: list[str] | None = None
    scheme_ids: list[str] | None = None
    include_document_metrics: bool = True
    include_readiness_metrics: bool = True


class PerClassMetric(BaseModel):
    status: EligibilityStatus
    support: int
    tp: int
    fp: int
    fn: int
    precision_pct: float | None = None
    recall_pct: float | None = None
    f1_pct: float | None = None


class EligibilityMetrics(BaseModel):
    total_scenarios: int
    correct_classifications: int
    incorrect_classifications: int
    accuracy_pct: float | None = None
    macro_precision_pct: float | None = None
    macro_recall_pct: float | None = None
    macro_f1_pct: float | None = None
    per_class: list[PerClassMetric]


class UncertaintyMetrics(BaseModel):
    incomplete_scenarios: int
    correctly_identified_incomplete: int
    conflicting_scenarios: int
    correctly_identified_conflicting: int
    expected_missing_fields_total: int
    correctly_detected_missing_fields: int
    missing_field_detection_rate_pct: float | None = None
    expected_conflicts_total: int
    correctly_detected_conflicts: int
    conflict_detection_rate_pct: float | None = None
    total_followup_questions_generated: int
    duplicate_followup_questions_generated: int
    question_duplication_rate_pct: float | None = None


class DocumentChecklistMetrics(BaseModel):
    evaluated_pairs: int
    total_expected_documents: int
    total_identified_mandatory_documents: int
    correctly_identified_documents: int
    missing_from_roadmap_count: int
    extra_mandatory_count: int
    document_completeness_pct: float | None = None
    document_precision_pct: float | None = None


class ReadinessEvaluationSummary(BaseModel):
    assessed: bool
    total_schemes_assessed: int
    low_risk_count: int
    medium_risk_count: int
    high_risk_count: int
    not_applicable_count: int
    average_readiness_score_pct: float | None = None
    note: str


class ScenarioEvaluationResult(BaseModel):
    persona_id: str
    persona_name: str
    scheme_id: str
    scheme_name: str
    expected_status: str
    actual_status: str | None = None
    passed: bool
    missing_fields_expected: list[str] = Field(default_factory=list)
    missing_fields_actual: list[str] = Field(default_factory=list)
    conflicting_fields_expected: list[str] = Field(default_factory=list)
    conflicting_fields_actual: list[str] = Field(default_factory=list)
    expected_documents: list[str] = Field(default_factory=list)
    identified_documents: list[str] = Field(default_factory=list)
    missing_from_roadmap: list[str] = Field(default_factory=list)
    extra_in_roadmap: list[str] = Field(default_factory=list)
    document_outcome: Literal["complete", "incomplete", "not_evaluated"] = "not_evaluated"


class PersonaEvaluationResult(BaseModel):
    persona_id: str
    persona_name: str
    category: str
    scenario: str
    scenarios_evaluated: int
    scenarios_passed: int
    followup_questions_count: int
    duplicate_questions_count: int
    readiness_overall_risk: str | None = None
    readiness_overall_score: int | None = None
    errors: list[str] = Field(default_factory=list)
    scenario_results: list[ScenarioEvaluationResult] = Field(default_factory=list)


class EvaluationRunResponse(BaseModel):
    """Complete synthetic evaluation suite report."""

    run_id: str
    generated_at: datetime
    project_name: str = "Sevarth"
    total_personas: int
    total_scenarios: int
    eligibility_metrics: EligibilityMetrics
    confusion_matrix: dict[str, dict[str, int]]
    uncertainty_metrics: UncertaintyMetrics
    document_metrics: DocumentChecklistMetrics
    readiness_summary: ReadinessEvaluationSummary
    errors_and_inconsistencies: list[str] = Field(default_factory=list)
    failed_scenarios: list[ScenarioEvaluationResult] = Field(default_factory=list)
    persona_results: list[PersonaEvaluationResult] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
