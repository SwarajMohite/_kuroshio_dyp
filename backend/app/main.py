from __future__ import annotations

import csv
import json
import math
import os
import re
import urllib.parse
import urllib.request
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


STOP_WORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "have", "has", "had", "not", "but", "what", "who", "how", "can", "all",
    "scheme", "schemes", "yojana", "government", "india", "please", "tell",
    "about", "which", "will", "should", "must", "any", "into", "under",
}

UP_TO_DATE_FALLBACK: tuple[dict[str, Any], ...] = (
    {
        "scheme_name": "PM Surya Ghar: Muft Bijli Yojana (2024–2026)",
        "scheme_slug": "pm-surya-ghar-muft-bijli",
        "keywords": {"surya", "ghar", "solar", "rooftop", "bijli", "electricity", "muft"},
        "field": "benefits & eligibility",
        "excerpt": (
            "Provides up to 300 units of free electricity per month via rooftop solar installation "
            "with central financial subsidy (₹30,000 for 1 kW, ₹60,000 for 2 kW, ₹78,000 for 3 kW+). "
            "Eligible for Indian resident households with a valid electricity connection and roof ownership. "
            "Apply online at pmsuryaghar.gov.in with Aadhaar, electricity bill, and bank passbook."
        ),
        "source": "Up-to-date Fallback (pmsuryaghar.gov.in)",
    },
    {
        "scheme_name": "Mukhyamantri Majhi Ladki Bahin Yojana (Maharashtra)",
        "scheme_slug": "majhi-ladki-bahin",
        "keywords": {"ladki", "bahin", "majhi", "maharashtra", "women", "1500"},
        "field": "benefits & eligibility",
        "excerpt": (
            "Monthly financial assistance of ₹1,500 via DBT to eligible women aged 21–65 in Maharashtra "
            "with annual family income up to ₹2.5 Lakh. Documents: Aadhaar Card, Domicile/Birth proof, "
            "Income Certificate or Ration Card, Bank Passbook, and Hamipatra. Portal: ladakibahin.maharashtra.gov.in."
        ),
        "source": "Up-to-date Fallback (ladakibahin.maharashtra.gov.in)",
    },
    {
        "scheme_name": "PM-KISAN Samman Nidhi (2026 e-KYC & Installments)",
        "scheme_slug": "pm-kisan-2026",
        "keywords": {"pm-kisan", "kisan", "ekyc", "e-kyc", "6000", "farmer", "installment"},
        "field": "benefits & e-KYC",
        "excerpt": (
            "₹6,000/year in three ₹2,000 installments for landholding farmer families. "
            "Mandatory for 2025–2026 releases: Aadhaar-seeded bank account, land seeding verification, "
            "and e-KYC via pmkisan.gov.in OTP, Face Auth app, or nearest CSC."
        ),
        "source": "Up-to-date Fallback (pmkisan.gov.in)",
    },
    {
        "scheme_name": "PM Vidyalaxmi Scheme (Higher Education Loans)",
        "scheme_slug": "pm-vidyalaxmi",
        "keywords": {"vidyalaxmi", "education", "loan", "student", "qhei", "interest", "subvention"},
        "field": "benefits & eligibility",
        "excerpt": (
            "Collateral-free, guarantor-free education loans for meritorious students admitted to "
            "top Quality Higher Education Institutions (QHEIs). Provides 3% interest subvention for "
            "family income up to ₹8 Lakh and 75% credit guarantee up to ₹7.5 Lakh."
        ),
        "source": "Up-to-date Fallback (pmvidyalaxmi.co.in)",
    },
    {
        "scheme_name": "Subhadra Yojana (Odisha Women Empowerment)",
        "scheme_slug": "subhadra-yojana",
        "keywords": {"subhadra", "odisha", "women", "10000", "50000"},
        "field": "benefits & eligibility",
        "excerpt": (
            "Provides ₹10,000 per year (in two ₹5,000 installments) over 5 years (₹50,000 total) "
            "to eligible women aged 21–60 in Odisha via Aadhaar-enabled DBT."
        ),
        "source": "Up-to-date Fallback (subhadra.odisha.gov.in)",
    },
)


def _tokenize(text: str) -> list[str]:
    return [
        w
        for w in re.findall(r"[\w₹]+", text.casefold())
        if len(w) > 2 and w not in STOP_WORDS
    ]


@lru_cache(maxsize=1)
def _get_idf() -> dict[str, float]:
    schemes = get_schemes()
    total_docs = max(len(schemes), 1)
    df: Counter[str] = Counter()
    for scheme in schemes:
        unique_terms = set(_tokenize(_search_text(scheme)))
        for term in unique_terms:
            df[term] += 1
    return {
        term: math.log((total_docs + 1) / (count + 1)) + 1.0
        for term, count in df.items()
    }


def _best_excerpt(text: str, query_words: set[str], max_len: int = 700) -> str:
    if len(text) <= max_len:
        return text
    sentences = re.split(r"(?<=[.!?])\s+|\r?\n+", text)
    best_idx = 0
    best_score = -1
    for idx, sentence in enumerate(sentences):
        s_words = set(_tokenize(sentence))
        overlap = len(query_words & s_words)
        if overlap > best_score:
            best_score = overlap
            best_idx = idx
    snippet = " ".join(sentences[best_idx : best_idx + 3]).strip()
    if not snippet:
        snippet = text[:max_len].rstrip()
    if len(snippet) > max_len:
        snippet = snippet[:max_len].rstrip() + "…"
    return snippet


def _live_web_fallback(query: str) -> dict[str, Any] | None:
    if os.environ.get("SEVARTH_DISABLE_LIVE_FALLBACK") == "1":
        return None
    try:
        url = (
            "https://api.duckduckgo.com/?q="
            + urllib.parse.quote_plus(f"{query} government scheme India")
            + "&format=json&no_html=1&skip_disambig=1"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Sevarth/1.0"})
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
        abstract = (payload.get("AbstractText") or "").strip()
        heading = (payload.get("Heading") or "").strip()
        abstract_url = (payload.get("AbstractURL") or "").strip()
        if abstract:
            return {
                "scheme_name": heading or "Live Web Summary",
                "scheme_slug": "live-web-fallback",
                "field": "up-to-date summary",
                "excerpt": abstract[:700] + ("…" if len(abstract) > 700 else ""),
                "source": abstract_url or "Live Web Fallback",
                "source_type": "up_to_date_fallback",
            }
    except Exception:
        return None
    return None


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
                "source_type": "dataset",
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

    query_tokens = _tokenize(request.message)
    words = set(query_tokens)
    idf = _get_idf()

    ranked: list[tuple[float, dict[str, Any], str, str]] = []
    field_weights = {
        "documents": 1.6,
        "eligibility": 1.5,
        "benefits": 1.4,
        "application": 1.2,
        "details": 1.0,
    }

    for scheme in candidates:
        name_words = set(_tokenize(scheme["name"]))
        tag_words = set(_tokenize(scheme["tags"]))
        name_boost = sum(idf.get(w, 1.0) * 3.0 for w in (words & name_words))
        tag_boost = sum(idf.get(w, 1.0) * 2.0 for w in (words & tag_words))

        for field, weight in field_weights.items():
            text = scheme[field]
            if not text:
                continue
            text_words = set(_tokenize(text))
            matched = words & text_words
            if not matched and not (name_boost or tag_boost):
                continue
            field_score = sum(idf.get(w, 1.0) * weight for w in matched)
            total_score = field_score + name_boost + tag_boost
            if total_score > 0:
                ranked.append((total_score, scheme, field, text))

    ranked.sort(key=lambda item: item[0], reverse=True)
    citations: list[dict[str, Any]] = []
    seen_pairs: set[tuple[str, str]] = set()
    for _, scheme, field, text in ranked:
        pair = (scheme["slug"], field)
        if pair in seen_pairs:
            continue
        seen_pairs.add(pair)
        citations.append(
            {
                "scheme_name": scheme["name"],
                "scheme_slug": scheme["slug"],
                "field": field,
                "excerpt": _best_excerpt(text, words),
                "source": "Supplied dataset.csv",
                "source_type": "dataset",
            }
        )
        if len(citations) >= 3:
            break

    # Up-to-date scheme fallback for global RAG queries (when not scoped to a single scheme_slug)
    asks_recent = bool(
        re.search(r"\b(2024|2025|2026|latest|new|recent|update|ekyc|e-kyc)\b", request.message, re.I)
    )
    fallback_citations: list[dict[str, Any]] = []
    if not request.scheme_slug and (not citations or asks_recent or (ranked and ranked[0][0] < 4.0)):
        raw_words = set(re.findall(r"[\w₹-]+", request.message.casefold()))
        for entry in UP_TO_DATE_FALLBACK:
            overlap = len(raw_words & entry["keywords"])
            if overlap >= 1:
                fallback_citations.append(
                    {
                        "scheme_name": entry["scheme_name"],
                        "scheme_slug": entry["scheme_slug"],
                        "field": entry["field"],
                        "excerpt": entry["excerpt"],
                        "source": entry["source"],
                        "source_type": "up_to_date_fallback",
                    }
                )
        if not fallback_citations and not citations:
            live = _live_web_fallback(request.message)
            if live:
                fallback_citations.append(live)

    all_citations = (fallback_citations[:2] + citations)[:3] if asks_recent else (citations + fallback_citations)[:3]

    if not all_citations:
        answer = (
            "I couldn't find a matching passage in the supplied scheme dataset or up-to-date fallback. "
            "Try the scheme name or ask about a specific listed detail. I won't guess."
        )
    elif fallback_citations and not citations:
        answer = (
            "This scheme wasn't found in dataset.csv, so Sahayak used the up-to-date scheme fallback. "
            "Verify current rules on the official portal; this is not an eligibility decision."
        )
    elif fallback_citations:
        answer = (
            "Here are matching passages from dataset.csv along with up-to-date scheme fallback context. "
            "These are source excerpts, not an eligibility decision or a guarantee."
        )
    else:
        answer = (
            "Here are the closest passages from the supplied dataset. "
            "These are source excerpts, not an eligibility decision or a guarantee."
        )

    return {"answer": answer, "citations": all_citations}
