from __future__ import annotations

import csv
import os
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATASET = ROOT / "dataset.csv"
TEXT_FIELDS = ("details", "benefits", "eligibility", "application", "documents")
INDIAN_STATES = (
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
    "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
    "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra",
    "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry",
    "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
    "Uttar Pradesh", "Uttarakhand", "West Bengal",
)


def _clean(value: Any) -> str:
    text = str(value or "").strip()
    if len(text) >= 2 and text.startswith('"') and text.endswith('"'):
        text = text[1:-1]
    elif text.startswith('"'):
        text = text[1:]
    elif text.endswith('"'):
        text = text[:-1]
    return text.strip()


def _categories(value: str) -> list[str]:
    return [part.strip() for part in value.split(",") if part.strip()]


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "scheme"


def _document_items(value: str) -> list[str]:
    if not value:
        return []
    parts = re.split(r"(?:\r?\n)+|(?<=\.)\s+(?=[A-Z•\-\d])", value)
    items = [re.sub(r"^\s*(?:[-•*]|\d+[.)])\s*", "", part).strip() for part in parts]
    return [item for item in items if item]


@lru_cache(maxsize=1)
def get_schemes() -> tuple[dict[str, Any], ...]:
    path = Path(os.environ.get("SEVARTH_DATASET_PATH", str(DEFAULT_DATASET)))
    if not path.is_file():
        raise RuntimeError(f"Scheme dataset not found: {path}")

    schemes: list[dict[str, Any]] = []
    seen_slugs: Counter[str] = Counter()
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        for row_number, row in enumerate(csv.DictReader(handle), start=1):
            name = _clean(row.get("scheme_name"))
            if not name:
                continue

            base_slug = _clean(row.get("slug")) or _slugify(name)
            seen_slugs[base_slug] += 1
            slug = base_slug if seen_slugs[base_slug] == 1 else f"{base_slug}-{row_number}"
            category_text = _clean(row.get("schemeCategory"))
            categories = _categories(category_text) or ["Uncategorized"]
            scheme = {
                "slug": slug,
                "name": name,
                "level": _clean(row.get("level")) or "Unspecified",
                "category": categories[0],
                "categories": categories,
                "tags": _clean(row.get("tags")),
                **{field: _clean(row.get(field)) for field in TEXT_FIELDS},
            }
            scheme["documents_items"] = _document_items(scheme["documents"])
            schemes.append(scheme)
    return tuple(schemes)


def _search_text(scheme: dict[str, Any]) -> str:
    return " ".join(
        [scheme["name"], scheme["level"], scheme["category"], scheme["tags"], *scheme["categories"]]
        + [scheme[field] for field in TEXT_FIELDS]
    ).casefold()


def _public_scheme(scheme: dict[str, Any]) -> dict[str, Any]:
    return {
        key: value
        for key, value in scheme.items()
        if key != "documents_items"
    } | {"documents_items": scheme["documents_items"]}


app = FastAPI(title="Sevarth Scheme Discovery API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get(
        "SEVARTH_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(","),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    scheme_slug: str | None = None


class SuggestRequest(BaseModel):
    state: str = Field(default="", max_length=80)
    category: str = Field(default="", max_length=120)
    occupation: str = Field(default="", max_length=80)
    income: str = Field(default="", max_length=60)
    query: str = Field(default="", max_length=160)
    limit: int = Field(default=6, ge=1, le=24)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/meta")
def metadata() -> dict[str, Any]:
    schemes = get_schemes()
    categories = Counter(category for scheme in schemes for category in scheme["categories"])
    levels = Counter(scheme["level"] for scheme in schemes)
    tags = Counter(
        tag.strip()
        for scheme in schemes
        for tag in scheme["tags"].split(",")
        if tag.strip()
    )
    state_counts: list[dict[str, Any]] = []
    for state in INDIAN_STATES:
        needle = state.casefold()
        count = sum(
            1
            for scheme in schemes
            if scheme["level"].casefold() == "state" and needle in _search_text(scheme)
        )
        if count > 0:
            state_counts.append({"name": state, "count": count})
    state_counts.sort(key=lambda item: item["count"], reverse=True)

    return {
        "total": len(schemes),
        "levels": dict(levels),
        "categories": [
            {"name": name, "count": count}
            for name, count in categories.most_common()
        ],
        "states": state_counts,
        "top_tags": [
            {"name": name, "count": count}
            for name, count in tags.most_common(20)
        ],
        "dataset": "dataset.csv",
        "coverage_note": "Counts describe records in the supplied dataset, not independently verified or currently active schemes.",
    }


@app.get("/api/schemes")
def list_schemes(
    q: str = Query(default="", max_length=160),
    level: str = Query(default="", max_length=40),
    category: str = Query(default="", max_length=160),
    location: str = Query(default="", max_length=100),
    tag: str = Query(default="", max_length=80),
    benefit: str = Query(default="", max_length=80),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=18, ge=1, le=60),
) -> dict[str, Any]:
    schemes = get_schemes()
    query = q.casefold().strip()
    level_filter = level.casefold().strip()
    category_filter = category.casefold().strip()
    location_filter = location.casefold().strip()
    tag_filter = tag.casefold().strip()
    benefit_filter = benefit.casefold().strip()

    matches = []
    for scheme in schemes:
        searchable = _search_text(scheme)
        if query and query not in searchable:
            continue
        if level_filter and scheme["level"].casefold() != level_filter:
            continue
        if category_filter and category_filter not in {
            item.casefold() for item in scheme["categories"]
        }:
            continue
        if location_filter and location_filter not in searchable:
            continue
        if tag_filter and tag_filter not in scheme["tags"].casefold() and tag_filter not in searchable:
            continue
        if benefit_filter and benefit_filter not in scheme["benefits"].casefold() and benefit_filter not in searchable:
            continue
        matches.append(scheme)

    start = (page - 1) * page_size
    return {
        "items": [_public_scheme(item) for item in matches[start : start + page_size]],
        "total": len(matches),
        "page": page,
        "page_size": page_size,
    }


@app.post("/api/suggest")
def suggest_schemes(request: SuggestRequest) -> dict[str, Any]:
    schemes = get_schemes()
    state_q = request.state.casefold().strip()
    cat_q = request.category.casefold().strip()
    occ_q = request.occupation.casefold().strip()
    inc_q = request.income.casefold().strip()
    free_q = request.query.casefold().strip()

    scored: list[tuple[int, dict[str, Any], list[str]]] = []
    for scheme in schemes:
        score = 0
        reasons: list[str] = []
        searchable = _search_text(scheme)
        elig_text = scheme["eligibility"].casefold()
        ben_text = scheme["benefits"].casefold()

        if cat_q and any(cat_q in c.casefold() for c in scheme["categories"]):
            score += 4
            reasons.append(f"Category match: {scheme['category']}")
        if state_q:
            if state_q in searchable:
                score += 4
                reasons.append(f"Mentions {request.state.strip()}")
            elif scheme["level"].casefold() == "central":
                score += 2
                reasons.append("Central scheme (All India coverage)")
        if occ_q:
            occ_words = [w for w in re.findall(r"\w+", occ_q) if len(w) > 2]
            if any(w in elig_text or w in searchable for w in occ_words):
                score += 3
                reasons.append(f"Relevant to {request.occupation.strip()}")
        if inc_q:
            if inc_q == "low" and any(k in elig_text or k in ben_text for k in ("bpl", "below poverty", "income", "economically weaker", "ews", "free")):
                score += 2
                reasons.append("Mentions income / BPL / EWS support")
            elif inc_q in searchable:
                score += 2
                reasons.append(f"Matches income keyword: {request.income.strip()}")
        if free_q:
            q_words = [w for w in re.findall(r"[\w₹]+", free_q) if len(w) > 2]
            hits = sum(1 for w in q_words if w in searchable)
            if hits:
                score += hits * 2
                reasons.append("Matches search keywords")

        if score > 0:
            scored.append((score, scheme, reasons))

    scored.sort(key=lambda item: item[0], reverse=True)
    return {
        "items": [
            {
                "scheme": _public_scheme(scheme),
                "score": score,
                "match_reasons": reasons,
            }
            for score, scheme, reasons in scored[: request.limit]
        ],
        "total_evaluated": len(schemes),
    }


@app.get("/api/schemes/{slug}")
def get_scheme(slug: str) -> dict[str, Any]:
    for scheme in get_schemes():
        if scheme["slug"] == slug:
            return _public_scheme(scheme)
    raise HTTPException(status_code=404, detail="Scheme not found in the supplied dataset.")


@app.post("/api/chat")
def chat(request: ChatRequest) -> dict[str, Any]:
    schemes = get_schemes()
    if request.scheme_slug:
        candidates = [item for item in schemes if item["slug"] == request.scheme_slug]
        if not candidates:
            raise HTTPException(status_code=404, detail="Scheme not found in the supplied dataset.")
    else:
        candidates = list(schemes)

    if request.scheme_slug and re.search(
        r"\b(documents?|checklists?|paperwork)\b", request.message, re.I
    ):
        scheme = candidates[0]
        if scheme["documents"]:
            citation = {
                "scheme_name": scheme["name"],
                "scheme_slug": scheme["slug"],
                "field": "documents",
                "excerpt": scheme["documents"][:700] + ("…" if len(scheme["documents"]) > 700 else ""),
                "source": "Supplied dataset.csv",
            }
            answer = (
                "The supplied dataset lists this document information. "
                "Confirm the current checklist with the official scheme source. "
                "This is not an eligibility decision or a guarantee."
            )
            return {
                "answer": answer,
                "citations": [citation],
                "checklist_items": scheme["documents_items"],
            }
        return {
            "answer": (
                "The supplied dataset does not list documents for this scheme. "
                "Check the official scheme source; I won't infer a checklist. "
                "This is not an eligibility decision or a guarantee."
            ),
            "citations": [],
        }

    words = {
        word
        for word in re.findall(r"[\w₹]+", request.message.casefold())
        if len(word) > 2
    }
    ranked: list[tuple[int, dict[str, Any], str, str]] = []
    for scheme in candidates:
        for field in ("documents", "eligibility", "benefits", "application", "details"):
            text = scheme[field]
            if not text:
                continue
            text_words = set(re.findall(r"[\w₹]+", text.casefold()))
            score = len(words & text_words)
            if score:
                ranked.append((score, scheme, field, text))

    ranked.sort(key=lambda item: item[0], reverse=True)
    citations = []
    for _, scheme, field, text in ranked[:3]:
        excerpt = text[:700].rstrip()
        if len(text) > 700:
            excerpt += "…"
        citations.append(
            {
                "scheme_name": scheme["name"],
                "scheme_slug": scheme["slug"],
                "field": field,
                "excerpt": excerpt,
                "source": "Supplied dataset.csv",
            }
        )

    if not citations:
        answer = (
            "I couldn't find a matching passage in the supplied scheme dataset. "
            "Try the scheme name or ask about a specific listed detail. I won't guess."
        )
    else:
        answer = (
            "Here are the closest passages from the supplied dataset. "
            "These are source excerpts, not an eligibility decision or a guarantee."
        )

    return {"answer": answer, "citations": citations}
