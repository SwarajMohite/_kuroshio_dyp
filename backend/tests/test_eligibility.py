from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.app.eligibility import evaluate_eligibility, evaluate_single_scheme
from backend.app.eligibility_models import CitizenProfile, EligibilityRequest, FieldConflict
from backend.app.main import app
from backend.app.personas import get_personas
from backend.app.scheme_rules import SchemeDefinition, SchemeDocument, SchemeRule, get_structured_schemes


client = TestClient(app)


def _make_test_scheme(rules: list[SchemeRule], level: str = "Central", state: str | None = None) -> SchemeDefinition:
    return SchemeDefinition.model_construct(
        id="test_scheme",
        name="Test Scheme",
        level=level,
        state=state,
        source_url="https://india.gov.in/",
        additional_source_urls=[],
        effective_from=date(2024, 1, 1),
        effective_from_note=None,
        checked_on=date(2026, 12, 29),
        catalog_slug=None,
        benefits=["Test benefit"],
        rules=rules,
        documents=[
            SchemeDocument(
                id="aadhaar_card",
                name="Aadhaar Card",
                required_status="mandatory",
                dependencies=[],
            )
        ],
        notes_and_exceptions=[],
        unverified_details=[],
    )


def _rule(field: str, operator: str, value: object) -> SchemeRule:
    return SchemeRule(
        field=field,
        operator=operator,  # type: ignore[arg-type]
        value=value,  # type: ignore[arg-type]
        explanation=f"Condition for {field}.",
        question=f"Please provide {field}?",
    )


# A. BASIC RULE EVALUATION (eq, lte, gte, in)


def test_operators_pass_and_fail() -> None:
    # 1 & 2. eq passes and fails
    eq_scheme = _make_test_scheme([_rule("gender", "eq", "female")])
    assert evaluate_single_scheme(eq_scheme, {"gender": "female"}, set(), {}).status == "likely_eligible"
    assert evaluate_single_scheme(eq_scheme, {"gender": "male"}, set(), {}).status == "not_eligible"

    # 3 & 4. lte passes (boundary inclusive) and fails
    lte_scheme = _make_test_scheme([_rule("income", "lte", 250000)])
    assert evaluate_single_scheme(lte_scheme, {"income": 250000}, set(), {}).status == "likely_eligible"
    assert evaluate_single_scheme(lte_scheme, {"income": 250001}, set(), {}).status == "not_eligible"

    # 5 & 6. gte passes (boundary inclusive) and fails
    gte_scheme = _make_test_scheme([_rule("age", "gte", 21)])
    assert evaluate_single_scheme(gte_scheme, {"age": 21}, set(), {}).status == "likely_eligible"
    assert evaluate_single_scheme(gte_scheme, {"age": 20}, set(), {}).status == "not_eligible"

    # 7 & 8. in passes and fails
    in_scheme = _make_test_scheme([_rule("current_education_level", "in", ["diploma", "graduation"])])
    assert (
        evaluate_single_scheme(in_scheme, {"current_education_level": "diploma"}, set(), {}).status
        == "likely_eligible"
    )
    assert (
        evaluate_single_scheme(in_scheme, {"current_education_level": "class_11"}, set(), {}).status
        == "not_eligible"
    )


# B. STATUS HANDLING & PRIORITY


def test_status_priority_rules() -> None:
    scheme = _make_test_scheme(
        [
            _rule("age", "gte", 21),
            _rule("income", "lte", 250000),
            _rule("gender", "eq", "female"),
        ]
    )
    conflict_income = FieldConflict(
        field="income",
        profile_value=200000,
        profile_source="Questionnaire",
        document_value=300000,
        document_source="Income Certificate",
    )

    # 9. All conditions pass -> likely_eligible
    res_ok = evaluate_single_scheme(
        scheme, {"age": 25, "income": 200000, "gender": "female"}, set(), {}
    )
    assert res_ok.status == "likely_eligible"
    assert len(res_ok.matched_conditions) == 3

    # 10. One known condition fails -> not_eligible
    res_fail = evaluate_single_scheme(
        scheme, {"age": 19, "income": 200000, "gender": "female"}, set(), {}
    )
    assert res_fail.status == "not_eligible"

    # 11. Required info missing -> incomplete
    res_inc = evaluate_single_scheme(
        scheme, {"age": 25, "gender": "female"}, {"income"}, {}
    )
    assert res_inc.status == "incomplete"
    assert [q.field for q in res_inc.follow_up_questions] == ["income"]

    # 12. Unresolved conflict -> conflicting
    res_conf = evaluate_single_scheme(
        scheme,
        {"age": 25, "income": 200000, "gender": "female"},
        set(),
        {"income": conflict_income},
    )
    assert res_conf.status == "conflicting"
    assert [q.field for q in res_conf.follow_up_questions] == ["income"]

    # 13. Known failed condition + missing field -> not_eligible
    res_fail_miss = evaluate_single_scheme(
        scheme, {"age": 19, "gender": "female"}, {"income"}, {}
    )
    assert res_fail_miss.status == "not_eligible"

    # 14. Known failed condition + conflict -> not_eligible
    res_fail_conf = evaluate_single_scheme(
        scheme,
        {"age": 19, "income": 200000, "gender": "female"},
        set(),
        {"income": conflict_income},
    )
    assert res_fail_conf.status == "not_eligible"

    # 15. Missing field + conflict without failure -> conflicting
    res_miss_conf = evaluate_single_scheme(
        scheme,
        {"age": 25, "income": 200000},
        {"gender"},
        {"income": conflict_income},
    )
    assert res_miss_conf.status == "conflicting"

    # 16. Empty rules cannot return likely_eligible
    empty_scheme = _make_test_scheme([])
    res_empty = evaluate_single_scheme(empty_scheme, {"age": 25}, set(), {})
    assert res_empty.status == "incomplete"


# C. SCHEME-SPECIFIC TESTING (All 8 Module 1 schemes & all 18 personas)


def test_all_eight_schemes_and_all_personas_match_expected_outcomes() -> None:
    schemes = get_structured_schemes()
    assert len(schemes) == 8

    for persona in get_personas():
        req = EligibilityRequest(
            profile=CitizenProfile.model_validate(
                {**persona.profile, "full_name": persona.full_name}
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
        )
        res = evaluate_eligibility(req)
        by_scheme = {item.scheme_id: item for item in res.results}

        for expected in persona.expected_scenarios:
            actual = by_scheme[expected.scheme_id]
            assert actual.status == expected.expected_status, (
                f"Persona {persona.id} scheme {expected.scheme_id}: "
                f"expected {expected.expected_status}, got {actual.status}"
            )
            assert {c.field for c in actual.conflicting_conditions} == set(
                expected.conflicting_fields
            )
            assert {c.field for c in actual.missing_conditions} == set(
                expected.missing_fields
            )


def test_resolved_conflict_updates_evaluation() -> None:
    req = EligibilityRequest(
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
                document_source="Income Certificate",
                resolved=True,
                resolved_value=210000,
            )
        ],
        scheme_ids=["majhi_ladki_bahin"],
    )
    res = evaluate_eligibility(req)
    assert res.results[0].status == "likely_eligible"
    assert res.unresolved_conflicts == []


# D. DATA QUALITY, STATE APPLICABILITY & DEDUPLICATION


def test_state_applicability_and_question_deduplication() -> None:
    # Non-Maharashtra resident: Central schemes evaluated, Maharashtra state schemes marked not applicable
    gujarat_req = EligibilityRequest(
        profile=CitizenProfile(
            citizenship="Indian",
            state="Gujarat",
            gender="female",
            age=30,
            income=150000,
        )
    )
    gujarat_res = evaluate_eligibility(gujarat_req)
    assert gujarat_res.summary.not_applicable_other_state == 4
    for item in gujarat_res.grouped.not_applicable:
        assert item.level == "State"
        assert item.applicable is False
        assert item.follow_up_questions == []

    # Unknown state: Maharashtra schemes are incomplete (not silently assumed Maharashtra)
    unknown_state_req = EligibilityRequest(
        profile=CitizenProfile(gender="female", age=30, income=150000),
        unknown_fields=["state"],
    )
    unknown_state_res = evaluate_eligibility(unknown_state_req)
    maha_results = [r for r in unknown_state_res.results if r.level == "State"]
    assert all(r.applicable is True for r in maha_results)
    assert all(r.status == "incomplete" for r in maha_results)
    # Global follow-up questions should deduplicate 'state' into a single entry
    state_questions = [q for q in unknown_state_res.follow_up_questions if q.field == "state"]
    assert len(state_questions) == 1
    assert len(state_questions[0].scheme_ids) == 4


def test_validation_rejects_invalid_types_and_unsupported_operators() -> None:
    with pytest.raises(ValidationError):
        CitizenProfile(age=-1)
    with pytest.raises(ValidationError):
        CitizenProfile(income=-500)
    with pytest.raises(ValidationError):
        CitizenProfile(age=True)  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        EligibilityRequest(
            profile=CitizenProfile(income=100000),
            unknown_fields=["income"],
        )
    with pytest.raises(ValidationError):
        EligibilityRequest(
            profile=CitizenProfile(),
            scheme_ids=["non_existent_scheme"],
        )

    bad_op_scheme = _make_test_scheme(
        [
            SchemeRule.model_construct(
                field="age",
                operator="neq",
                value=18,
                explanation="Unsupported.",
                question="Age?",
            )
        ]
    )
    with pytest.raises(ValueError, match="Unsupported eligibility operator"):
        evaluate_single_scheme(bad_op_scheme, {"age": 20}, set(), {})


# E. API TESTING


def test_eligibility_api_endpoints() -> None:
    q_res = client.get("/api/eligibility/questions")
    assert q_res.status_code == 200
    q_data = q_res.json()
    assert q_data["total"] == 23
    assert len({item["field"] for item in q_data["items"]}) == 23

    assert client.get("/api/eligibility/questions", params={"scheme_ids": "bad_id"}).status_code == 422

    # Valid evaluate request with scheme filter
    eval_res = client.post(
        "/api/eligibility/evaluate",
        json={
            "profile": {
                "full_name": "Asha Deshmukh",
                "citizenship": "Indian",
                "state": "Maharashtra",
                "gender": "female",
                "age": 34,
                "income": 180000,
            },
            "unknown_fields": [],
            "conflicting_fields": [],
            "scheme_ids": ["majhi_ladki_bahin", "pm_kisan"],
        },
    )
    assert eval_res.status_code == 200
    payload = eval_res.json()
    assert payload["summary"]["total_evaluated"] == 2
    assert payload["summary"]["likely_eligible"] == 1
    assert payload["summary"]["incomplete"] == 1
    assert "Guidance only" in payload["guidance_disclaimer"]

    # Invalid requests return 422
    assert (
        client.post(
            "/api/eligibility/evaluate",
            json={"profile": {"age": -5}},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/eligibility/evaluate",
            json={"profile": {}, "scheme_ids": ["not_real"]},
        ).status_code
        == 422
    )
