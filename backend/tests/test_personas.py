from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.personas import get_persona, get_personas, load_personas
from backend.app.scheme_rules import get_structured_schemes


client = TestClient(app)


def _eval_rule_value(operator: str, actual: object, target: object) -> bool:
    if operator == "eq":
        return actual == target
    if operator == "lte":
        return float(actual) <= float(target)  # type: ignore[arg-type]
    if operator == "gte":
        return float(actual) >= float(target)  # type: ignore[arg-type]
    if operator == "in":
        return actual in target  # type: ignore[operator]
    raise AssertionError(f"Unsupported operator: {operator}")


def test_all_personas_load_with_unique_ids_and_required_fields() -> None:
    personas = load_personas()
    assert len(personas) == 18

    ids = [p.id for p in personas]
    assert len(ids) == len(set(ids))

    counts = {"likely_eligible": 0, "not_eligible": 0, "incomplete": 0, "conflicting": 0}
    for persona in personas:
        assert persona.name
        assert persona.full_name == persona.name
        assert persona.description
        assert persona.expected_scenarios
        counts[persona.category] += 1

    assert counts["likely_eligible"] >= 4
    assert counts["not_eligible"] >= 3
    assert counts["incomplete"] >= 3
    assert counts["conflicting"] >= 2


def test_canonical_fields_unknowns_conflicts_and_scheme_coverage() -> None:
    schemes = get_structured_schemes()
    scheme_map = {s.id: s for s in schemes}
    canonical_fields = {r.field for s in schemes for r in s.rules}
    canonical_doc_ids = {d.id for s in schemes for d in s.documents}

    valid_statuses = {"likely_eligible", "not_eligible", "incomplete", "conflicting"}
    covered_schemes: set[str] = set()

    for persona in get_personas():
        # Canonical profile keys & numeric income
        for key, value in persona.profile.items():
            assert key in canonical_fields
            if key == "income":
                assert isinstance(value, int) and not isinstance(value, bool)

        # Explicit unknown representation (never overlapping known profile fields)
        for field in persona.unknown_fields:
            assert field in canonical_fields
            assert field not in persona.profile

        # Conflicting fields preserve both values & sources
        for conflict in persona.conflicting_fields:
            assert conflict.field in canonical_fields
            assert conflict.profile_value != conflict.document_value
            assert conflict.profile_source
            assert conflict.document_source
            assert persona.profile[conflict.field] == conflict.profile_value
            assert persona.from_docs[conflict.field] == conflict.document_value

        # Documents held use Module 1 doc IDs
        for doc in persona.documents_held:
            assert doc.id in canonical_doc_ids

        # Expected scenarios reference existing schemes and valid statuses
        for scenario in persona.expected_scenarios:
            assert scenario.scheme_id in scheme_map
            assert scenario.expected_status in valid_statuses
            covered_schemes.add(scenario.scheme_id)

            # Verify expected_status independently against Module 1 rules
            scheme = scheme_map[scenario.scheme_id]
            has_failed = False
            has_conflict = False
            has_missing = False
            conflict_fields_for_scheme: set[str] = set()
            missing_fields_for_scheme: set[str] = set()

            for rule in scheme.rules:
                in_profile = rule.field in persona.profile
                in_docs = rule.field in persona.from_docs
                if in_profile and in_docs:
                    p_val = persona.profile[rule.field]
                    d_val = persona.from_docs[rule.field]
                    if p_val != d_val:
                        p_ok = _eval_rule_value(rule.operator, p_val, rule.value)
                        d_ok = _eval_rule_value(rule.operator, d_val, rule.value)
                        if p_ok != d_ok:
                            has_conflict = True
                            conflict_fields_for_scheme.add(rule.field)
                        elif not p_ok:
                            has_failed = True
                    else:
                        if not _eval_rule_value(rule.operator, p_val, rule.value):
                            has_failed = True
                elif in_profile:
                    if not _eval_rule_value(
                        rule.operator, persona.profile[rule.field], rule.value
                    ):
                        has_failed = True
                elif in_docs:
                    if not _eval_rule_value(
                        rule.operator, persona.from_docs[rule.field], rule.value
                    ):
                        has_failed = True
                else:
                    has_missing = True
                    missing_fields_for_scheme.add(rule.field)

            derived_status = (
                "not_eligible"
                if has_failed
                else "conflicting"
                if has_conflict
                else "incomplete"
                if has_missing
                else "likely_eligible"
            )
            assert scenario.expected_status == derived_status, (
                f"{persona.id} -> {scenario.scheme_id}: expected {scenario.expected_status}, "
                f"computed {derived_status}"
            )
            assert set(scenario.conflicting_fields) == conflict_fields_for_scheme
            assert set(scenario.missing_fields) == missing_fields_for_scheme

    # All 8 Module 1 schemes must be covered across the synthetic persona set
    assert covered_schemes == set(scheme_map.keys())


def test_get_personas_endpoint_and_filters() -> None:
    response = client.get("/api/personas")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 18
    assert data["total_personas"] == 18
    assert len(data["items"]) == 18
    assert "Synthetic citizen test personas only" in data["synthetic_notice"]

    # Filter by category
    res_inc = client.get("/api/personas", params={"category": "incomplete"})
    assert res_inc.status_code == 200
    inc_data = res_inc.json()
    assert inc_data["total"] == 4
    assert inc_data["total_personas"] == 18
    assert all(item["category"] == "incomplete" for item in inc_data["items"])

    # Filter by scenario
    res_scen = client.get("/api/personas", params={"scenario": "conflicting_income"})
    assert res_scen.status_code == 200
    assert res_scen.json()["total"] == 1
    assert res_scen.json()["items"][0]["id"] == "rekha_salunkhe_conflict_income"

    # Filter by scheme_id
    res_scheme = client.get("/api/personas", params={"scheme_id": "pm_kisan"})
    assert res_scheme.status_code == 200
    scheme_items = res_scheme.json()["items"]
    assert len(scheme_items) >= 3
    assert all(
        any(s["scheme_id"] == "pm_kisan" for s in item["expected_scenarios"])
        for item in scheme_items
    )

    # Combined filters
    res_combo = client.get(
        "/api/personas",
        params={"category": "likely_eligible", "scheme_id": "majhi_ladki_bahin"},
    )
    assert res_combo.status_code == 200
    assert res_combo.json()["total"] >= 2

    # Invalid query params return 422
    assert client.get("/api/personas", params={"category": "unknown"}).status_code == 422
    assert client.get("/api/personas", params={"scheme_id": "bad_scheme"}).status_code == 422
    assert client.get("/api/personas", params={"scenario": "bad value!"}).status_code == 422


def test_get_persona_by_id_and_404() -> None:
    response = client.get("/api/personas/asha_deshmukh_ladki_bahin")
    assert response.status_code == 200
    payload = response.json()
    assert payload["id"] == "asha_deshmukh_ladki_bahin"
    assert payload["name"] == "Asha Deshmukh"
    assert get_persona("asha_deshmukh_ladki_bahin") is not None

    missing = client.get("/api/personas/does_not_exist")
    assert missing.status_code == 404
    assert "not found" in missing.json()["detail"].lower()
