from __future__ import annotations

from datetime import date
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from backend.app.scheme_rules import (
    SCHEMES_DIR,
    SchemeDefinition,
    get_structured_scheme,
    get_structured_schemes,
    load_all_schemes,
)


EXPECTED_SCHEME_IDS = {
    "pm_kisan",
    "pm_surya_ghar",
    "ayushman_bharat_pmjay",
    "pm_ujjwala_2",
    "majhi_ladki_bahin",
    "panjabrao_deshmukh_hostel",
    "rajarshi_shahu_merit_sc",
    "cmegp_maharashtra",
}


def _valid_scheme_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "id": "sample_scheme",
        "name": "Sample Welfare Scheme",
        "level": "State",
        "state": "Maharashtra",
        "source_url": "https://maharashtra.gov.in/",
        "effective_from": "2024-01-01",
        "checked_on": "2026-12-29",
        "benefits": ["Monthly assistance of ₹1,000."],
        "rules": [
            {
                "field": "state",
                "operator": "eq",
                "value": "Maharashtra",
                "explanation": "Resident of Maharashtra only.",
                "question": "Which state do you reside in?",
            },
            {
                "field": "income",
                "operator": "lte",
                "value": 250000,
                "explanation": "Annual income must be within limit.",
                "question": "What is your annual family income?",
            },
        ],
        "documents": [
            {
                "id": "aadhaar_card",
                "name": "Aadhaar Card",
                "required_status": "mandatory",
                "dependencies": [],
                "waiting_period_days": None,
            },
            {
                "id": "income_certificate",
                "name": "Income Certificate",
                "required_status": "mandatory",
                "dependencies": ["aadhaar_card"],
                "waiting_period_days": 15,
            },
        ],
    }
    payload.update(overrides)
    return payload


def test_all_scheme_json_files_load_and_validate() -> None:
    schemes = load_all_schemes(SCHEMES_DIR)
    assert len(schemes) == 8
    assert {scheme.id for scheme in schemes} == EXPECTED_SCHEME_IDS

    cached = get_structured_schemes()
    assert len(cached) == 8
    assert get_structured_scheme("majhi_ladki_bahin") is not None
    assert get_structured_scheme("nonexistent_scheme") is None


def test_both_central_and_maharashtra_schemes_are_represented() -> None:
    schemes = get_structured_schemes()
    central = [s for s in schemes if s.level == "Central"]
    state = [s for s in schemes if s.level == "State"]

    assert len(central) == 4
    assert len(state) == 4
    assert all(s.state is None for s in central)
    assert all(s.state == "Maharashtra" for s in state)


def test_required_fields_urls_dates_and_operators_are_valid() -> None:
    allowed_operators = {"eq", "lte", "gte", "in"}

    for scheme in get_structured_schemes():
        assert scheme.id
        assert scheme.name
        assert str(scheme.source_url).startswith(("http://", "https://"))
        assert isinstance(scheme.checked_on, date)
        if scheme.effective_from is not None:
            assert isinstance(scheme.effective_from, date)
            assert scheme.effective_from <= scheme.checked_on
        assert len(scheme.benefits) >= 1
        assert len(scheme.rules) >= 1
        assert len(scheme.documents) >= 1

        doc_ids = {doc.id for doc in scheme.documents}
        for rule in scheme.rules:
            assert rule.operator in allowed_operators
            assert rule.field
            assert rule.explanation
            assert rule.question

        for doc in scheme.documents:
            assert doc.id
            assert doc.name
            for dep in doc.dependencies:
                assert dep in doc_ids
            if doc.waiting_period_days is not None:
                assert doc.waiting_period_days >= 0


def test_invalid_operator_and_value_types_are_rejected() -> None:
    with pytest.raises(ValidationError):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(
                rules=[
                    {
                        "field": "age",
                        "operator": "between",
                        "value": 25,
                        "explanation": "Unsupported operator.",
                        "question": "Age?",
                    }
                ]
            )
        )

    with pytest.raises(ValidationError):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(
                rules=[
                    {
                        "field": "income",
                        "operator": "lte",
                        "value": "250000",
                        "explanation": "Non-numeric value for lte.",
                        "question": "Income?",
                    }
                ]
            )
        )

    with pytest.raises(ValidationError):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(
                rules=[
                    {
                        "field": "category",
                        "operator": "in",
                        "value": [],
                        "explanation": "Empty list for in.",
                        "question": "Category?",
                    }
                ]
            )
        )


def test_unknown_document_dependency_is_rejected() -> None:
    with pytest.raises(ValidationError, match="unknown dependency"):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(
                documents=[
                    {
                        "id": "income_certificate",
                        "name": "Income Certificate",
                        "required_status": "mandatory",
                        "dependencies": ["missing_doc"],
                    }
                ]
            )
        )


def test_circular_document_dependencies_are_rejected() -> None:
    with pytest.raises(ValidationError, match="Circular document dependency"):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(
                documents=[
                    {
                        "id": "doc_a",
                        "name": "Document A",
                        "required_status": "mandatory",
                        "dependencies": ["doc_b"],
                    },
                    {
                        "id": "doc_b",
                        "name": "Document B",
                        "required_status": "mandatory",
                        "dependencies": ["doc_c"],
                    },
                    {
                        "id": "doc_c",
                        "name": "Document C",
                        "required_status": "mandatory",
                        "dependencies": ["doc_a"],
                    },
                ]
            )
        )


def test_self_dependency_and_invalid_dates_or_urls_are_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValidationError, match="cannot depend on itself"):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(
                documents=[
                    {
                        "id": "doc_a",
                        "name": "Document A",
                        "required_status": "mandatory",
                        "dependencies": ["doc_a"],
                    }
                ]
            )
        )

    with pytest.raises(ValidationError):
        SchemeDefinition.model_validate(_valid_scheme_payload(source_url="not-a-url"))

    with pytest.raises(ValidationError):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(effective_from="2027-01-01", checked_on="2026-12-29")
        )

    with pytest.raises(ValidationError):
        SchemeDefinition.model_validate(
            _valid_scheme_payload(level="Central", state="Maharashtra")
        )

    bad_file = tmp_path / "wrong_filename.json"
    bad_file.write_text(json.dumps(_valid_scheme_payload()), encoding="utf-8")
    with pytest.raises(ValueError, match="must match filename stem"):
        load_all_schemes(tmp_path)
