from __future__ import annotations

from datetime import date

from fastapi.testclient import TestClient

from backend.app.eligibility_models import CitizenProfile
from backend.app.main import app
from backend.app.readiness import assess_readiness
from backend.app.readiness_models import ReadinessRequest
from backend.app.roadmap_models import HeldDocumentInput
from backend.app.scheme_rules import SchemeDefinition, SchemeDocument, SchemeRule


client = TestClient(app)
TODAY = date(2026, 12, 29)


def _verified_doc(doc_id: str, name: str, full_name: str = "Asha Deshmukh", expires: date | None = None) -> HeldDocumentInput:
    return HeldDocumentInput(
        document_id=doc_id,
        document_name=name,
        status="verified",
        confirmed=True,
        verified=True,
        expiry_date=expires,
        name_on_document=full_name,
    )


def test_all_mandatory_ready_and_missing_cases() -> None:
    # 1. All 3 mandatory docs verified for pm_kisan -> 100%, LOW risk
    res_ready = assess_readiness(
        ReadinessRequest(
            scheme_ids=["pm_kisan"],
            profile=CitizenProfile(full_name="Ramesh Patil", owns_cultivable_land=True),
            documents_held=[
                _verified_doc("aadhaar_card", "Aadhaar Card", "Ramesh Patil"),
                _verified_doc("land_ownership_records", "7/12 Extract", "Ramesh Patil"),
                _verified_doc("bank_passbook", "Bank Passbook", "Ramesh Patil"),
            ],
        ),
        today=TODAY,
    )
    s = res_ready.schemes[0]
    assert s.readiness_score == 100
    assert s.readiness_status == "ready"
    assert s.risk_level == "LOW"
    assert s.blockers == []

    # 2. One mandatory doc missing -> 67%, HIGH risk
    res_one_missing = assess_readiness(
        ReadinessRequest(
            scheme_ids=["pm_kisan"],
            profile=CitizenProfile(full_name="Ramesh Patil"),
            documents_held=[
                _verified_doc("aadhaar_card", "Aadhaar Card", "Ramesh Patil"),
                _verified_doc("land_ownership_records", "7/12 Extract", "Ramesh Patil"),
            ],
        ),
        today=TODAY,
    )
    s1 = res_one_missing.schemes[0]
    assert s1.readiness_score == 67
    assert s1.risk_level == "HIGH"
    assert s1.missing_documents == ["bank_passbook"]
    assert any(b.reason_code == "MISSING_MANDATORY_DOCUMENT" for b in s1.blockers)

    # 3. Multiple mandatory documents missing -> 0%, HIGH risk
    res_multi_missing = assess_readiness(
        ReadinessRequest(scheme_ids=["pm_kisan"], profile=CitizenProfile()),
        today=TODAY,
    )
    assert res_multi_missing.schemes[0].readiness_score == 0
    assert len(res_multi_missing.schemes[0].missing_documents) == 3
    assert res_multi_missing.schemes[0].risk_level == "HIGH"


def test_uploaded_unknown_expired_rejected_correction_and_name_mismatch() -> None:
    # 4 & 10. Uploaded unverified + unknown verification status (held, verified=None)
    res_unverified = assess_readiness(
        ReadinessRequest(
            scheme_ids=["pm_kisan"],
            profile=CitizenProfile(full_name="Ramesh Patil"),
            documents_held=[
                HeldDocumentInput(
                    document_id="aadhaar_card",
                    document_name="Aadhaar Card",
                    status="uploaded",
                    confirmed=False,
                ),
                HeldDocumentInput(
                    document_id="land_ownership_records",
                    document_name="Land Record",
                    status="held",
                    confirmed=True,
                    verified=None,  # unknown verification status
                ),
                _verified_doc("bank_passbook", "Bank Passbook", "Ramesh Patil"),
            ],
        ),
        today=TODAY,
    )
    su = res_unverified.schemes[0]
    assert su.readiness_score == 33
    assert su.risk_level == "MEDIUM"
    assert "aadhaar_card" in su.unverified_documents
    assert "land_ownership_records" in su.unverified_documents
    assert any(
        b.reason_code == "VALIDATION_NOT_POSSIBLE"
        for b in su.blockers
        if b.document_id == "land_ownership_records"
    )

    # 6. Expired document -> HIGH risk, EXPIRED_DOCUMENT
    res_expired = assess_readiness(
        ReadinessRequest(
            scheme_ids=["pm_kisan"],
            profile=CitizenProfile(full_name="Ramesh Patil"),
            documents_held=[
                _verified_doc("aadhaar_card", "Aadhaar Card", "Ramesh Patil"),
                _verified_doc("land_ownership_records", "7/12", "Ramesh Patil", expires=date(2024, 1, 1)),
                _verified_doc("bank_passbook", "Bank Passbook", "Ramesh Patil"),
            ],
        ),
        today=TODAY,
    )
    assert res_expired.schemes[0].risk_level == "HIGH"
    assert res_expired.schemes[0].expired_documents == ["land_ownership_records"]
    assert any(b.reason_code == "EXPIRED_DOCUMENT" for b in res_expired.schemes[0].blockers)

    # 7 & 8. Rejected and needs_correction
    res_bad = assess_readiness(
        ReadinessRequest(
            scheme_ids=["pm_kisan"],
            profile=CitizenProfile(full_name="Ramesh Patil"),
            documents_held=[
                HeldDocumentInput(document_id="aadhaar_card", document_name="Aadhaar", status="rejected"),
                HeldDocumentInput(document_id="land_ownership_records", document_name="Land", status="needs_correction"),
                _verified_doc("bank_passbook", "Bank Passbook", "Ramesh Patil"),
            ],
        ),
        today=TODAY,
    )
    codes = {b.reason_code for b in res_bad.schemes[0].blockers}
    assert "DOCUMENT_REJECTED" in codes
    assert "DOCUMENT_REQUIRES_CORRECTION" in codes
    assert res_bad.schemes[0].risk_level == "HIGH"

    # 9. Name mismatch (< 85%) + OCR field consistency mismatch
    res_mismatch = assess_readiness(
        ReadinessRequest(
            scheme_ids=["pm_kisan"],
            profile=CitizenProfile(full_name="Asha Deshmukh", state="Maharashtra"),
            documents_held=[
                _verified_doc("aadhaar_card", "Aadhaar", full_name="Sunita Kulkarni"),
                HeldDocumentInput(
                    document_id="land_ownership_records",
                    document_name="7/12",
                    status="verified",
                    verified=True,
                    name_on_document="Asha Deshmukh",
                    extracted_hints={"state": "Gujarat"},
                ),
                _verified_doc("bank_passbook", "Bank Passbook", "Asha Deshmukh"),
            ],
        ),
        today=TODAY,
    )
    assert res_mismatch.schemes[0].risk_level == "HIGH"
    mismatch_codes = {b.reason_code for b in res_mismatch.schemes[0].blockers}
    assert "DOCUMENT_NAME_MISMATCH" in mismatch_codes
    assert "FIELD_CONSISTENCY_REVIEW" in mismatch_codes


def test_conditional_optional_and_zero_mandatory_edge_cases() -> None:
    # 11. Conditional document required (SC category on CMEGP -> caste_certificate counted)
    res_sc = assess_readiness(
        ReadinessRequest(
            scheme_ids=["cmegp_maharashtra"],
            profile=CitizenProfile(state="Maharashtra", category="sc"),
        ),
        today=TODAY,
    )
    sc_caste = next(d for d in res_sc.schemes[0].document_details if d.document_id == "caste_certificate")
    assert sc_caste.counted_in_score is True

    # 12. Conditional document not required (General category on CMEGP -> caste_certificate excluded)
    res_gen = assess_readiness(
        ReadinessRequest(
            scheme_ids=["cmegp_maharashtra"],
            profile=CitizenProfile(state="Maharashtra", category="general"),
        ),
        today=TODAY,
    )
    gen_caste = next(d for d in res_gen.schemes[0].document_details if d.document_id == "caste_certificate")
    assert gen_caste.counted_in_score is False
    assert res_gen.schemes[0].total_mandatory_documents == res_sc.schemes[0].total_mandatory_documents - 1

    # 13. Conditional document unknown -> CONDITIONAL_REQUIREMENT_UNKNOWN
    res_unknown_cond = assess_readiness(
        ReadinessRequest(
            scheme_ids=["majhi_ladki_bahin"],
            profile=CitizenProfile(state="Maharashtra"),
        ),
        today=TODAY,
    )
    assert any(
        b.reason_code == "CONDITIONAL_REQUIREMENT_UNKNOWN"
        for b in res_unknown_cond.schemes[0].blockers
    )

    # 14 & 15. Optional documents excluded & zero applicable mandatory docs -> None / not_applicable
    rule = SchemeRule(field="state", operator="eq", value="Maharashtra", explanation="Test", question="State?")
    opt_only_scheme = SchemeDefinition.model_construct(
        id="opt_only",
        name="Optional Only Scheme",
        level="State",
        state="Maharashtra",
        source_url="https://maharashtra.gov.in/",
        additional_source_urls=[],
        effective_from=date(2024, 1, 1),
        effective_from_note=None,
        checked_on=TODAY,
        catalog_slug=None,
        benefits=["Test"],
        rules=[rule],
        documents=[
            SchemeDocument(id="opt_doc", name="Optional Doc", required_status="optional", dependencies=[])
        ],
        notes_and_exceptions=[],
        unverified_details=[],
    )
    res_zero = assess_readiness(
        ReadinessRequest.model_construct(
            scheme_ids=["opt_only"],
            profile=CitizenProfile(state="Maharashtra"),
            eligibility_statuses={},
            documents_held=[],
        ),
        schemes=[opt_only_scheme],
        today=TODAY,
    )
    assert res_zero.schemes[0].readiness_score is None
    assert res_zero.schemes[0].readiness_status == "not_applicable"
    assert res_zero.schemes[0].risk_level == "NOT_APPLICABLE"
    assert len(res_zero.schemes[0].optional_documents) == 1


def test_multiple_schemes_shared_docs_and_readiness_api() -> None:
    # 16, 17, 21, 22, 23
    res = client.post(
        "/api/readiness",
        json={
            "scheme_ids": ["majhi_ladki_bahin", "panjabrao_deshmukh_hostel"],
            "profile": {
                "full_name": "Asha Deshmukh",
                "state": "Maharashtra",
                "gender": "female",
                "age": 24,
                "income": 180000,
            },
            "documents_held": [
                {
                    "document_id": "aadhaar_card",
                    "document_name": "Aadhaar Card",
                    "status": "verified",
                    "confirmed": True,
                    "verified": True,
                    "name_on_document": "Asha Deshmukh",
                }
            ],
        },
    )
    assert res.status_code == 200
    payload = res.json()
    assert payload["summary"]["total_selected_schemes"] == 2
    assert payload["summary"]["ready_mandatory_documents"] == 1  # Shared aadhaar counted once in summary
    assert payload["summary"]["overall_risk_level"] == "HIGH"
    assert "Preparation readiness assessment only" in payload["disclaimer"]

    # Invalid scheme ID -> 422
    assert client.post("/api/readiness", json={"scheme_ids": ["bad_scheme"]}).status_code == 422
    # Invalid document status -> 422
    assert (
        client.post(
            "/api/readiness",
            json={
                "scheme_ids": ["pm_kisan"],
                "documents_held": [{"document_name": "Aadhaar", "status": "bogus_status"}],
            },
        ).status_code
        == 422
    )
