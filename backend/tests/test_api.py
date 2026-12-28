from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_meta_reports_supplied_dataset_coverage() -> None:
    response = client.get("/api/meta")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 3400
    assert data["levels"] == {"State": 2859, "Central": 541}
    assert "not independently verified" in data["coverage_note"]


def test_scheme_search_and_detail_use_dataset_records() -> None:
    search = client.get("/api/schemes", params={"q": "AICTE", "page_size": 5})

    assert search.status_code == 200
    results = search.json()
    assert results["total"] >= 1
    assert any(item["slug"] == "astpss" for item in results["items"])

    detail = client.get("/api/schemes/astpss")
    assert detail.status_code == 200
    assert detail.json()["name"] == "AICTE SHORT TERM TRAINING PROGRAMME-SFURTI SCHEME"


def test_imported_names_and_category_labels_are_normalized() -> None:
    first = client.get("/api/schemes", params={"page_size": 1}).json()["items"][0]

    assert first["name"].startswith("Immediate Relief Assistance")
    assert first["category"] == "Agriculture"
    assert "Social welfare & Empowerment" in first["categories"]


def test_assistant_returns_cited_source_passages_without_eligibility_claims() -> None:
    response = client.post(
        "/api/chat",
        json={
            "message": "What documents are required?",
            "scheme_slug": "ira-wrflsncs",
        },
    )

    assert response.status_code == 200
    result = response.json()
    assert result["citations"]
    assert all(item["source"] == "Supplied dataset.csv" for item in result["citations"])
    assert result["citations"][0]["field"] == "documents"
    assert "eligibility decision" in result["answer"]


def test_unknown_scheme_and_empty_question_are_rejected() -> None:
    assert client.get("/api/schemes/not-a-real-scheme").status_code == 404
    assert client.post("/api/chat", json={"message": ""}).status_code == 422


def test_assistant_does_not_fill_in_missing_document_requirements() -> None:
    response = client.post(
        "/api/chat",
        json={"message": "What documents are required?", "scheme_slug": "astpss"},
    )

    assert response.status_code == 200
    result = response.json()
    assert result["citations"] == []
    assert "does not list documents" in result["answer"]
