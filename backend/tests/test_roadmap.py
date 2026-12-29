from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend.app.eligibility_models import CitizenProfile
from backend.app.main import app
from backend.app.roadmap import build_document_roadmap
from backend.app.roadmap_models import HeldDocumentInput, RoadmapRequest
from backend.app.scheme_rules import SchemeDefinition, SchemeDocument, SchemeRule


client = TestClient(app)


def test_document_aggregation_deduplication_and_dependency_order() -> None:
    req = RoadmapRequest(
        scheme_ids=["majhi_ladki_bahin", "panjabrao_deshmukh_hostel"],
        profile=CitizenProfile(state="Maharashtra", gender="female", age=22, income=180000),
        documents_held=[
            HeldDocumentInput(
                document_id="aadhaar_card",
                document_name="Aadhaar Card",
                status="held",
                confirmed=True,
            )
        ],
    )
    res = build_document_roadmap(req)

    # Aadhaar is shared by both schemes -> merged once with both scheme IDs
    aadhaar_docs = [d for d in res.documents if d.document_id == "aadhaar_card"]
    assert len(aadhaar_docs) == 1
    assert set(aadhaar_docs[0].related_scheme_ids) == {
        "majhi_ladki_bahin",
        "panjabrao_deshmukh_hostel",
    }

    # Prerequisites must always precede dependent documents
    assert res.dependency_order.index("aadhaar_card") < res.dependency_order.index(
        "domicile_certificate"
    )
    assert res.dependency_order.index("aadhaar_card") < res.dependency_order.index(
        "income_certificate"
    )
    assert res.dependency_order.index("aadhaar_card") < res.dependency_order.index(
        "bank_passbook"
    )

    # Aadhaar is completed; domicile/income/bank have Aadhaar satisfied so they are available/needs_review (not blocked)
    assert "aadhaar_card" in res.completed_documents
    assert "domicile_certificate" not in res.blocked_documents


def test_unverified_uploaded_and_expired_documents_do_not_satisfy_prerequisites() -> None:
    # Uploaded OCR document is NOT verified/completed -> blocks dependent documents
    req_uploaded = RoadmapRequest(
        scheme_ids=["majhi_ladki_bahin"],
        profile=CitizenProfile(state="Maharashtra", gender="female", age=28, income=150000),
        documents_held=[
            HeldDocumentInput(
                document_id="aadhaar_card",
                document_name="Aadhaar Card",
                status="uploaded",
                confirmed=False,
            ),
            HeldDocumentInput(
                document_id="domicile_certificate",
                document_name="Maharashtra Domicile Certificate",
                status="held",
                confirmed=True,
                expiry_date=date(2020, 1, 1),  # Expired!
            ),
        ],
    )
    res = build_document_roadmap(req_uploaded, today=date(2026, 12, 29))
    assert "aadhaar_card" not in res.completed_documents
    assert "aadhaar_card" in res.needs_review_documents
    assert "domicile_certificate" not in res.completed_documents
    assert "bank_passbook" in res.blocked_documents

    domicile_item = next(d for d in res.documents if d.document_id == "domicile_certificate")
    assert domicile_item.is_expired is True


def test_conditional_documents_and_verified_waiting_periods() -> None:
    # General category on CMEGP -> caste_certificate marked not_required
    res_general = build_document_roadmap(
        RoadmapRequest(
            scheme_ids=["cmegp_maharashtra"],
            profile=CitizenProfile(state="Maharashtra", category="general", age=27),
        )
    )
    caste_doc = next(d for d in res_general.documents if d.document_id == "caste_certificate")
    assert caste_doc.applicability == "not_required"
    assert "caste_certificate" not in res_general.dependency_order

    # SC category on CMEGP -> caste_certificate applicable with verified 45-day wait
    res_sc = build_document_roadmap(
        RoadmapRequest(
            scheme_ids=["cmegp_maharashtra"],
            profile=CitizenProfile(state="Maharashtra", category="sc", age=27),
        )
    )
    caste_doc_sc = next(d for d in res_sc.documents if d.document_id == "caste_certificate")
    assert caste_doc_sc.applicability == "applicable"
    assert caste_doc_sc.waiting_period_days == 45
    assert "Maharashtra Right to Public Services Act" in (caste_doc_sc.waiting_period_source or "")

    # Unverified waiting period (e.g. pan_card) explicitly states "Processing time not verified."
    pan_doc = next(d for d in res_sc.documents if d.document_id == "pan_card")
    assert pan_doc.waiting_period_days is None
    assert pan_doc.waiting_period_display == "Processing time not verified."


def test_missing_dependency_flagged_and_cycle_rejected() -> None:
    rule = SchemeRule(
        field="state",
        operator="eq",
        value="Maharashtra",
        explanation="Test",
        question="State?",
    )
    scheme_missing_dep = SchemeDefinition.model_construct(
        id="test_missing_dep",
        name="Test Missing Dep",
        level="State",
        state="Maharashtra",
        source_url="https://maharashtra.gov.in/",
        additional_source_urls=[],
        effective_from=date(2024, 1, 1),
        effective_from_note=None,
        checked_on=date(2026, 12, 29),
        catalog_slug=None,
        benefits=["Test"],
        rules=[rule],
        documents=[
            SchemeDocument(
                id="doc_x",
                name="Document X",
                required_status="mandatory",
                dependencies=["nonexistent_prereq"],
            )
        ],
        notes_and_exceptions=[],
        unverified_details=[],
    )
    res = build_document_roadmap(
        RoadmapRequest.model_construct(
            scheme_ids=["test_missing_dep"],
            profile=CitizenProfile(),
            documents_held=[],
            task_status_overrides={},
        ),
        schemes=[scheme_missing_dep],
    )
    assert len(res.flagged_dependencies) == 1
    assert "nonexistent_prereq" in res.flagged_dependencies[0]

    scheme_cycle = SchemeDefinition.model_construct(
        id="test_cycle",
        name="Test Cycle",
        level="State",
        state="Maharashtra",
        source_url="https://maharashtra.gov.in/",
        additional_source_urls=[],
        effective_from=date(2024, 1, 1),
        effective_from_note=None,
        checked_on=date(2026, 12, 29),
        catalog_slug=None,
        benefits=["Test"],
        rules=[rule],
        documents=[
            SchemeDocument(id="a", name="Doc A", required_status="mandatory", dependencies=["b"]),
            SchemeDocument(id="b", name="Doc B", required_status="mandatory", dependencies=["a"]),
        ],
        notes_and_exceptions=[],
        unverified_details=[],
    )
    with pytest.raises(ValueError, match="Circular document dependency"):
        build_document_roadmap(
            RoadmapRequest.model_construct(
                scheme_ids=["test_cycle"],
                profile=CitizenProfile(),
                documents_held=[],
                task_status_overrides={},
            ),
            schemes=[scheme_cycle],
        )


def test_roadmap_api_and_end_to_end_three_personas() -> None:
    # Invalid scheme ID returns 422
    assert client.post("/api/roadmap", json={"scheme_ids": ["bad_id"]}).status_code == 422

    # 1. Likely eligible persona: Asha Deshmukh
    asha = client.get("/api/personas/asha_deshmukh_ladki_bahin").json()
    asha_eval = client.post(
        "/api/eligibility/evaluate",
        json={"profile": {**asha["profile"], "full_name": asha["full_name"]}},
    ).json()
    eligible_ids = [s["scheme_id"] for s in asha_eval["grouped"]["likely_eligible"]]
    assert "majhi_ladki_bahin" in eligible_ids
    asha_roadmap = client.post(
        "/api/roadmap",
        json={
            "scheme_ids": eligible_ids,
            "profile": asha["profile"],
            "documents_held": [
                {
                    "document_id": d["id"],
                    "document_name": d["name"],
                    "status": "held" if d["confirmed"] else "uploaded",
                    "confirmed": d["confirmed"],
                    "expiry_date": d["expires"],
                }
                for d in asha["documents_held"]
            ],
        },
    ).json()
    assert "aadhaar_card" in asha_roadmap["completed_documents"]
    assert len(asha_roadmap["missing_documents"]) >= 1

    # 2. Incomplete persona: Meera Bhosale -> clarify income -> roadmap
    meera = client.get("/api/personas/meera_bhosale_missing_income").json()
    meera_clarify = client.post(
        "/api/eligibility/clarify",
        json={
            "profile": meera["profile"],
            "unknown_fields": meera["unknown_fields"],
            "conflicting_fields": [],
            "answers": [{"field": "income", "value": 160000}],
            "resolved_conflicts": [],
            "scheme_ids": ["majhi_ladki_bahin"],
        },
    ).json()
    assert meera_clarify["evaluation"]["grouped"]["likely_eligible"][0]["scheme_id"] == "majhi_ladki_bahin"
    meera_roadmap = client.post(
        "/api/roadmap",
        json={
            "scheme_ids": ["majhi_ladki_bahin"],
            "profile": meera_clarify["updated_profile"],
            "documents_held": [
                {
                    "document_id": d["id"],
                    "document_name": d["name"],
                    "status": "held" if d["confirmed"] else "uploaded",
                    "confirmed": d["confirmed"],
                }
                for d in meera["documents_held"]
            ],
            "task_status_overrides": {"passport_photo": "completed"},
        },
    ).json()
    assert "aadhaar_card" in meera_roadmap["completed_documents"]
    assert "passport_photo" in meera_roadmap["completed_documents"]
    assert "domicile_certificate" in meera_roadmap["needs_review_documents"]

    # 3. Conflicting persona: Rekha Salunkhe -> resolve conflict -> roadmap
    rekha = client.get("/api/personas/rekha_salunkhe_conflict_income").json()
    rekha_clarify = client.post(
        "/api/eligibility/clarify",
        json={
            "profile": rekha["profile"],
            "unknown_fields": [],
            "conflicting_fields": rekha["conflicting_fields"],
            "answers": [],
            "resolved_conflicts": [
                {
                    "field": "income",
                    "selected_value": 210000,
                    "resolution_source": "Citizen Questionnaire",
                }
            ],
            "scheme_ids": ["majhi_ladki_bahin"],
        },
    ).json()
    assert rekha_clarify["evaluation"]["grouped"]["likely_eligible"][0]["scheme_id"] == "majhi_ladki_bahin"
    rekha_roadmap = client.post(
        "/api/roadmap",
        json={"scheme_ids": ["majhi_ladki_bahin"], "profile": rekha_clarify["updated_profile"]},
    ).json()
    assert rekha_roadmap["dependency_order"].index("aadhaar_card") < rekha_roadmap[
        "dependency_order"
    ].index("income_certificate")
