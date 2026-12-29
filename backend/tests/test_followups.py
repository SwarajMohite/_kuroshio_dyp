from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.clarification_models import (
    ClarificationAnswer,
    ClarifyRequest,
    ResolvedConflictInput,
)
from backend.app.eligibility import evaluate_eligibility
from backend.app.eligibility_models import CitizenProfile, EligibilityRequest, FieldConflict
from backend.app.followups import (
    apply_profile_clarifications,
    generate_followup_questions,
    reevaluate_after_clarification,
)
from backend.app.main import app


client = TestClient(app)


def test_missing_and_conflicting_questions_merged_and_prioritized() -> None:
    req = EligibilityRequest(
        profile=CitizenProfile(
            citizenship="Indian",
            gender="female",
            age=30,
            income=210000,
        ),
        unknown_fields=["state"],
        conflicting_fields=[
            FieldConflict(
                field="income",
                profile_value=210000,
                profile_source="Citizen Questionnaire",
                document_value=340000,
                document_source="Income Certificate (Synthetic)",
            )
        ],
        scheme_ids=["majhi_ladki_bahin", "cmegp_maharashtra", "pm_kisan"],
    )
    evaluation = evaluate_eligibility(req)
    questions = generate_followup_questions(evaluation, req)

    # Deduplicated: state affects both majhi_ladki_bahin & cmegp_maharashtra -> asked once
    fields = [q.field for q in questions]
    assert len(fields) == len(set(fields))

    state_q = next(q for q in questions if q.field == "state")
    assert set(state_q.related_scheme_ids) == {"majhi_ladki_bahin", "cmegp_maharashtra"}
    assert state_q.reason == "missing"

    income_q = next(q for q in questions if q.field == "income")
    assert income_q.reason == "conflicting"
    assert len(income_q.conflict_options) == 2

    # Conflicting question must rank ahead of single-scheme missing questions
    pm_kisan_only_q = next(q for q in questions if q.field == "owns_cultivable_land")
    assert income_q.priority > pm_kisan_only_q.priority


def test_unrelated_questions_are_not_generated_for_failed_or_eligible_schemes() -> None:
    req = EligibilityRequest(
        profile=CitizenProfile(
            citizenship="Indian",
            state="Maharashtra",
            gender="male",
            age=30,
            income=150000,
            is_student=False,
        ),
        scheme_ids=["majhi_ladki_bahin", "panjabrao_deshmukh_hostel"],
    )
    evaluation = evaluate_eligibility(req)
    assert all(r.status == "not_eligible" for r in evaluation.results)
    assert generate_followup_questions(evaluation, req) == []


def test_conflict_resolution_preserves_history_and_reevaluates() -> None:
    clarify_req = ClarifyRequest(
        profile=CitizenProfile(
            citizenship="Indian",
            state="Maharashtra",
            gender="female",
            age=36,
            income=210000,
        ),
        unknown_fields=[],
        conflicting_fields=[
            FieldConflict(
                field="income",
                profile_value=210000,
                profile_source="Citizen Questionnaire",
                document_value=340000,
                document_source="Income Certificate (Synthetic)",
            )
        ],
        answers=[],
        resolved_conflicts=[
            ResolvedConflictInput(
                field="income",
                selected_value=210000,
                resolution_source="Citizen Questionnaire",
            )
        ],
        scheme_ids=["majhi_ladki_bahin"],
    )
    res = reevaluate_after_clarification(clarify_req)
    assert res.resolved_fields == ["income"]
    assert res.unresolved_conflicts == []
    assert res.evaluation.grouped.likely_eligible[0].scheme_id == "majhi_ladki_bahin"
    assert len(res.conflict_history) == 1
    assert res.conflict_history[0].resolved is True
    assert res.conflict_history[0].resolved_value == 210000
    assert res.conflict_history[0].resolved_at is not None
    assert len(res.conflict_history[0].entries) == 2


def test_unresolved_conflict_remains_conflicting_and_cannot_be_silently_overwritten() -> None:
    # No resolved_conflicts submitted -> stays conflicting
    res = reevaluate_after_clarification(
        ClarifyRequest(
            profile=CitizenProfile(
                citizenship="Indian",
                state="Maharashtra",
                gender="female",
                age=36,
                income=210000,
            ),
            conflicting_fields=[
                FieldConflict(
                    field="income",
                    profile_value=210000,
                    profile_source="Questionnaire",
                    document_value=340000,
                    document_source="Document",
                )
            ],
            scheme_ids=["majhi_ladki_bahin"],
        )
    )
    assert len(res.unresolved_conflicts) == 1
    assert res.evaluation.grouped.conflicting[0].scheme_id == "majhi_ladki_bahin"

    # Trying to overwrite an unresolved conflict via answers[] without confirmation is rejected
    with pytest.raises(ValueError, match="unresolved conflict"):
        apply_profile_clarifications(
            ClarifyRequest(
                profile=CitizenProfile(state="Maharashtra", gender="female", age=36, income=210000),
                conflicting_fields=[
                    FieldConflict(
                        field="income",
                        profile_value=210000,
                        profile_source="Questionnaire",
                        document_value=340000,
                        document_source="Document",
                    )
                ],
                answers=[ClarificationAnswer(field="income", value=180000)],
                scheme_ids=["majhi_ladki_bahin"],
            )
        )


def test_updating_unknown_field_removes_it_and_rejects_invalid_answers() -> None:
    res = client.post(
        "/api/eligibility/clarify",
        json={
            "profile": {
                "citizenship": "Indian",
                "state": "Maharashtra",
                "gender": "female",
                "age": 32,
            },
            "unknown_fields": ["income"],
            "conflicting_fields": [],
            "answers": [{"field": "income", "value": 180000, "mark_unknown": False}],
            "resolved_conflicts": [],
            "scheme_ids": ["majhi_ladki_bahin"],
        },
    )
    assert res.status_code == 200
    payload = res.json()
    assert "income" not in payload["unknown_fields"]
    assert payload["updated_profile"]["income"] == 180000
    assert payload["evaluation"]["grouped"]["likely_eligible"][0]["scheme_id"] == "majhi_ladki_bahin"
    assert payload["remaining_question_count"] == 0

    # Invalid negative income must return 422
    bad_res = client.post(
        "/api/eligibility/clarify",
        json={
            "profile": {"state": "Maharashtra"},
            "unknown_fields": ["income"],
            "conflicting_fields": [],
            "answers": [{"field": "income", "value": -5000}],
            "resolved_conflicts": [],
        },
    )
    assert bad_res.status_code == 422
