from __future__ import annotations

import copy
import json

from fastapi.testclient import TestClient

from backend.app.evaluation import run_evaluation
from backend.app.evaluation_models import EvaluationRunRequest
from backend.app.main import app
from backend.app.personas import PERSONAS_PATH


client = TestClient(app)


def test_full_synthetic_evaluation_metrics_and_immutability() -> None:
    before_bytes = PERSONAS_PATH.read_bytes()
    report = run_evaluation(EvaluationRunRequest())
    after_bytes = PERSONAS_PATH.read_bytes()

    # Does not mutate persona source file
    assert before_bytes == after_bytes

    # All 18 synthetic personas and their scenarios evaluated
    assert report.total_personas == 18
    assert report.total_scenarios >= 30
    assert report.eligibility_metrics.correct_classifications == report.total_scenarios
    assert report.eligibility_metrics.incorrect_classifications == 0
    assert report.eligibility_metrics.accuracy_pct == 100.0
    assert report.eligibility_metrics.macro_f1_pct == 100.0
    assert len(report.eligibility_metrics.per_class) == 4

    # Confusion matrix diagonal matches support counts
    for row in report.eligibility_metrics.per_class:
        assert row.support >= 1
        assert report.confusion_matrix[row.status][row.status] == row.support
        assert row.precision_pct == 100.0
        assert row.recall_pct == 100.0
        assert row.f1_pct == 100.0

    # Uncertainty metrics
    assert report.uncertainty_metrics.missing_field_detection_rate_pct == 100.0
    assert report.uncertainty_metrics.conflict_detection_rate_pct == 100.0
    assert report.uncertainty_metrics.duplicate_followup_questions_generated == 0
    assert report.uncertainty_metrics.question_duplication_rate_pct == 0.0

    # Document checklist completeness & precision against evaluation_fixtures.json
    assert report.document_metrics.evaluated_pairs == report.total_scenarios
    assert report.document_metrics.missing_from_roadmap_count == 0
    assert report.document_metrics.extra_mandatory_count == 0
    assert report.document_metrics.document_completeness_pct == 100.0
    assert report.document_metrics.document_precision_pct == 100.0

    # Readiness summary uses actual assess_readiness() conservatively
    assert report.readiness_summary.assessed is True
    assert report.readiness_summary.total_schemes_assessed == report.total_scenarios


def test_isolated_invalid_persona_and_zero_denominator_handling() -> None:
    raw = json.loads(PERSONAS_PATH.read_text(encoding="utf-8"))
    subset = copy.deepcopy(raw[:2])
    # Inject a malformed persona AND a persona with an inconsistent expected_status
    malformed = {"id": "broken_persona", "name": "Broken", "profile": {"age": -99}}
    inconsistent = copy.deepcopy(raw[0])
    inconsistent["id"] = "inconsistent_persona"
    inconsistent["expected_scenarios"][0]["expected_status"] = "not_eligible"  # mismatches Module 1 rules

    report = run_evaluation(
        EvaluationRunRequest(),
        personas_data=[malformed, inconsistent, *subset],
    )
    assert report.total_personas == 4
    assert len(report.errors_and_inconsistencies) >= 2
    assert any("broken_persona" in msg for msg in report.errors_and_inconsistencies)
    assert any("inconsistent_persona" in msg for msg in report.errors_and_inconsistencies)
    assert len(report.failed_scenarios) == 1

    # Zero-support / zero-denominator safe handling when filtering to one persona with only likely_eligible
    single_report = run_evaluation(
        EvaluationRunRequest(
            persona_ids=["ramesh_patil_pm_kisan"],
            scheme_ids=["pm_kisan"],
            include_document_metrics=False,
            include_readiness_metrics=False,
        )
    )
    assert single_report.total_personas == 1
    assert single_report.total_scenarios == 1
    assert single_report.uncertainty_metrics.missing_field_detection_rate_pct is None
    assert single_report.uncertainty_metrics.conflict_detection_rate_pct is None
    assert single_report.uncertainty_metrics.question_duplication_rate_pct is None
    assert single_report.document_metrics.document_completeness_pct is None
    assert single_report.readiness_summary.assessed is False

    incomplete_class = next(
        c for c in single_report.eligibility_metrics.per_class if c.status == "incomplete"
    )
    assert incomplete_class.support == 0
    assert incomplete_class.precision_pct is None
    assert incomplete_class.recall_pct is None
    assert incomplete_class.f1_pct is None


def test_evaluation_api_endpoint_and_validation() -> None:
    res = client.post("/api/evaluation/run", json={})
    assert res.status_code == 200
    data = res.json()
    assert data["project_name"] == "Sevarth"
    assert data["total_personas"] == 18
    assert len(data["limitations"]) >= 5
    assert "confusion_matrix" in data
    assert "uncertainty_metrics" in data
    assert "document_metrics" in data
    assert "readiness_summary" in data

    # Invalid persona_id or scheme_id returns 422
    assert (
        client.post("/api/evaluation/run", json={"persona_ids": ["nonexistent"]}).status_code
        == 422
    )
    assert (
        client.post("/api/evaluation/run", json={"scheme_ids": ["nonexistent"]}).status_code
        == 422
    )
