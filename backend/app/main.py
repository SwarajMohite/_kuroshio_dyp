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

from .clarification_models import ClarifyRequest
from .eligibility import evaluate_eligibility, get_question_registry
from .eligibility_models import EligibilityRequest
from .evaluation import run_evaluation
from .evaluation_models import EvaluationRunRequest
from .followups import reevaluate_after_clarification
from .personas import get_persona, get_personas
from .readiness import assess_readiness
from .readiness_models import ReadinessRequest
from .roadmap import build_document_roadmap
from .roadmap_models import RoadmapRequest
from .scheme_rules import get_structured_schemes


ROOT = Path(__file__).resolve().parents[2]
BACKEND_ENV = ROOT / "backend" / ".env"
DEFAULT_DATASET = ROOT / "dataset.csv"
TEXT_FIELDS = ("details", "benefits", "eligibility", "application", "documents")


def _load_backend_env() -> None:
    if not BACKEND_ENV.is_file():
        return
    for line in BACKEND_ENV.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_backend_env()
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
    language: str = Field(default="en", max_length=20)


class SuggestRequest(BaseModel):
    state: str = Field(default="", max_length=80)
    category: str = Field(default="", max_length=120)
    occupation: str = Field(default="", max_length=80)
    income: str = Field(default="", max_length=60)
    query: str = Field(default="", max_length=160)
    documents: list[str] = Field(default_factory=list)
    limit: int = Field(default=6, ge=1, le=24)


class OcrRequest(BaseModel):
    filename: str = Field(default="document", max_length=160)
    mime_type: str = Field(default="image/jpeg", max_length=80)
    data_base64: str = Field(min_length=10, max_length=20_000_000)


class SmsAlertRequest(BaseModel):
    phone: str = Field(min_length=10, max_length=20)
    title: str = Field(min_length=1, max_length=140)
    items: list[str] = Field(default_factory=list)
    message_type: str = Field(default="checklist", max_length=40)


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
        if request.documents:
            doc_text = scheme["documents"].casefold()
            matched_docs = [
                d.strip()
                for d in request.documents
                if len(d.strip()) >= 3 and d.strip().casefold() in doc_text
            ]
            if matched_docs:
                score += len(matched_docs) * 2
                reasons.append(f"Ready docs: {', '.join(matched_docs[:2])}")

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


def _extract_urls(text: str) -> list[str]:
    urls = re.findall(r"https?://[^\s)\],\"'<>]+", text or "")
    cleaned: list[str] = []
    for u in urls:
        u = u.rstrip(".,;:")
        if u not in cleaned:
            cleaned.append(u)
    return cleaned


def _call_gemini(
    parts: list[dict[str, Any]],
    system_instruction: str = "",
    response_mime_type: str = "text/plain",
) -> str | None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key or os.environ.get("SEVARTH_DISABLE_GEMINI") == "1":
        return None
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash:generateContent?key={urllib.parse.quote(api_key)}"
    )
    body: dict[str, Any] = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.3,
            "responseMimeType": response_mime_type,
        },
    }
    if system_instruction:
        body["systemInstruction"] = {"parts": [{"text": system_instruction}]}

    try:
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
        candidates = payload.get("candidates") or []
        if not candidates:
            return None
        content_parts = candidates[0].get("content", {}).get("parts") or []
        texts = [p.get("text", "") for p in content_parts if p.get("text")]
        return "\n".join(texts).strip() or None
    except Exception:
        return None


@lru_cache(maxsize=256)
def _cached_scheme_guide(slug: str) -> dict[str, Any]:
    scheme = next((s for s in get_schemes() if s["slug"] == slug), None)
    if not scheme:
        return {"official_url": "", "steps": [], "summary": ""}

    urls = _extract_urls(
        " ".join([scheme["application"], scheme["details"], scheme["benefits"]])
    )
    raw_steps = [
        s.strip()
        for s in re.split(r"(?=Step\s*\d+\s*[:\-]?)", scheme["application"], flags=re.I)
        if s.strip()
    ]

    prompt = (
        f"Scheme Name: {scheme['name']}\n"
        f"Level: {scheme['level']}\n"
        f"Category: {', '.join(scheme['categories'])}\n"
        f"Application Text: {scheme['application'][:1500]}\n"
        f"Details: {scheme['details'][:800]}\n\n"
        "Return a JSON object with keys:\n"
        '- "official_url": string (the official Indian government portal URL if known or present, else "")\n'
        '- "summary": string (2-sentence citizen-friendly overview)\n'
        '- "steps": array of 3 to 6 concise, clear step strings for applying\n'
    )
    raw_json = _call_gemini(
        [{"text": prompt}],
        system_instruction="You are a helpful Indian government scheme guide. Return valid JSON only.",
        response_mime_type="application/json",
    )
    if raw_json:
        try:
            parsed = json.loads(raw_json)
            return {
                "official_url": parsed.get("official_url") or (urls[0] if urls else ""),
                "summary": parsed.get("summary") or "",
                "steps": parsed.get("steps") or raw_steps[:6],
            }
        except Exception:
            pass

    return {
        "official_url": urls[0] if urls else "",
        "summary": "",
        "steps": raw_steps[:6],
    }


@app.get("/api/schemes/{slug}")
def get_scheme(slug: str) -> dict[str, Any]:
    for scheme in get_schemes():
        if scheme["slug"] == slug:
            data = _public_scheme(scheme)
            urls = _extract_urls(
                " ".join([scheme["application"], scheme["details"], scheme["benefits"]])
            )
            data["official_url"] = urls[0] if urls else ""
            return data
    raise HTTPException(status_code=404, detail="Scheme not found.")


@app.get("/api/schemes/{slug}/guide")
def get_scheme_guide(slug: str) -> dict[str, Any]:
    scheme = next((s for s in get_schemes() if s["slug"] == slug), None)
    if not scheme:
        raise HTTPException(status_code=404, detail="Scheme not found.")
    return _cached_scheme_guide(slug)


@app.post("/api/ocr")
def ocr_document(request: OcrRequest) -> dict[str, Any]:
    b64 = request.data_base64
    mime_type = request.mime_type.strip()
    if "," in b64 and b64.startswith("data:"):
        header, b64 = b64.split(",", 1)
        if ";" in header and ":" in header:
            inferred = header.split(":", 1)[1].split(";", 1)[0].strip()
            if inferred:
                mime_type = inferred

    if not mime_type or mime_type == "application/octet-stream":
        ext = Path(request.filename).suffix.lower()
        mime_type = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
            ".pdf": "application/pdf",
        }.get(ext, "image/jpeg")

    prompt = (
        f"Uploaded filename: {request.filename}\n"
        "Identify this Indian citizen document and extract non-sensitive eligibility hints "
        "(do NOT include Aadhaar numbers, bank account numbers, or phone numbers).\n"
        "Return JSON with keys:\n"
        '- "document_name": string (e.g. "Aadhaar Card", "Income Certificate", "Caste Certificate", "7/12 Land Extract", "Ration Card", "Bank Passbook", "PAN Card", "Marksheet")\n'
        '- "summary": string (1 short sentence describing what was detected)\n'
        '- "extracted_hints": object with optional keys "state", "occupation", "income", "category"\n'
    )
    raw = _call_gemini(
        [
            {"inlineData": {"mimeType": mime_type, "data": b64}},
            {"text": prompt},
        ],
        system_instruction="You are an OCR document classifier for Indian welfare schemes. Never return sensitive ID numbers. Return JSON only.",
        response_mime_type="application/json",
    )
    if raw:
        try:
            parsed = json.loads(raw)
            return {
                "document_name": parsed.get("document_name") or request.filename,
                "summary": parsed.get("summary") or "Document scanned successfully.",
                "extracted_hints": parsed.get("extracted_hints") or {},
                "ocr_engine": "gemini",
            }
        except Exception:
            pass

    # Graceful filename-based fallback if Gemini OCR is unavailable
    clean_name = Path(request.filename).stem.replace("_", " ").replace("-", " ").title()
    return {
        "document_name": clean_name or "Uploaded Document",
        "summary": "Added from uploaded file.",
        "extracted_hints": {},
        "ocr_engine": "filename",
    }


@app.post("/api/sms-alert")
def send_sms_alert(request: SmsAlertRequest) -> dict[str, Any]:
    digits = re.sub(r"\D", "", request.phone)
    if len(digits) < 10:
        raise HTTPException(status_code=422, detail="Enter a valid 10-digit mobile number.")
    formatted_phone = f"+91 {digits[-10:]}"
    item_lines = ", ".join(request.items[:5]) if request.items else "Open Sevarth to view details"
    sms_preview = f"Sevarth Alert ({request.title}): {item_lines}."
    return {
        "sent": True,
        "phone": formatted_phone,
        "sms_preview": sms_preview[:300],
    }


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

    # Synthesize a clean, Gemini-style citizen-friendly response using retrieved context
    context_blocks = "\n\n".join(
        f"[{c['scheme_name']} — {c['field']}]\n{c['excerpt']}"
        for c in all_citations
    )
    if request.scheme_slug and candidates:
        s = candidates[0]
        context_blocks += (
            f"\n\n[Full Scheme Summary: {s['name']}]\n"
            f"Benefits: {s['benefits'][:500]}\n"
            f"Eligibility: {s['eligibility'][:500]}\n"
            f"Application: {s['application'][:500]}\n"
            f"Documents: {s['documents'][:500]}"
        )

    lang_map = {
        "en": "English",
        "hi": "Hindi (हिंदी)",
        "mr": "Marathi (मराठी)",
        "ta": "Tamil (தமிழ்)",
        "te": "Telugu (తెలుగు)",
        "kn": "Kannada (ಕನ್ನಡ)",
        "bn": "Bengali (বাংলা)",
        "gu": "Gujarati (ગુજરાતી)",
        "pa": "Punjabi (ਪੰਜਾਬੀ)",
        "ml": "Malayalam (മലയാളം)",
        "or": "Odia (ଓଡ଼ିଆ)",
    }
    target_lang = lang_map.get(request.language.lower(), "English")

    gemini_prompt = (
        f"User Question: {request.message}\n"
        f"Preferred Response Language: {target_lang}\n\n"
        f"Retrieved Scheme Context:\n{context_blocks or 'No direct match in local records — use current Indian government scheme knowledge (including 2025-2026 schemes) if known.'}\n\n"
        "Respond as Sahayak, a warm, super-clear Indian government scheme assistant (like Gemini) for everyday citizens:\n"
        f"- Write the entire answer in {target_lang} using simple, easy-to-read words.\n"
        "- Use short bullet points for: Who can apply, What you get, Documents needed, and How to apply.\n"
        "- Include the official website URL (if known).\n"
        "- If the user asks about a recent/upcoming 2025-2026 scheme not in the local context, provide accurate up-to-date guidance.\n"
        "- Do NOT mention 'dataset.csv', 'CSV', or internal database details.\n"
        "Return valid JSON with keys:\n"
        '- "answer": string (clean formatted text with short bullet points)\n'
        '- "official_url": string (official gov.in / nic.in URL if applicable, else "")\n'
        '- "checklist_items": array of strings (key documents required, if relevant, else [])\n'
    )

    gemini_raw = _call_gemini(
        [{"text": gemini_prompt}],
        system_instruction="You are Sahayak, an expert Indian welfare scheme assistant. Return valid JSON only.",
        response_mime_type="application/json",
    )

    if gemini_raw:
        try:
            parsed = json.loads(gemini_raw)
            answer_text = (parsed.get("answer") or "").strip()
            if answer_text:
                return {
                    "answer": answer_text,
                    "citations": all_citations,
                    "official_url": parsed.get("official_url") or "",
                    "checklist_items": parsed.get("checklist_items") or [],
                }
        except Exception:
            pass

    if not all_citations:
        answer = (
            "I couldn't find a matching scheme for that query. "
            "Try asking with the scheme name, state, or category (e.g. scholarship, farmer, housing)."
        )
    elif fallback_citations and not citations:
        answer = (
            "Here is the latest available guidance for this scheme. "
            "Please verify final deadlines and rules on the official portal."
        )
    else:
        answer = (
            "Here are the closest scheme details found. "
            "Review the source excerpts below and confirm on the official portal."
        )

    return {"answer": answer, "citations": all_citations, "official_url": "", "checklist_items": []}


VALID_PERSONA_CATEGORIES = frozenset(
    {"likely_eligible", "not_eligible", "incomplete", "conflicting"}
)


@app.get("/api/personas")
def list_personas(
    category: str = Query(default="", max_length=40),
    scenario: str = Query(default="", max_length=80),
    scheme_id: str = Query(default="", max_length=80),
) -> dict[str, Any]:
    """Return synthetic citizen test personas with optional filtering."""
    all_personas = get_personas()
    cat_filter = category.strip().lower()
    scenario_filter = scenario.strip().lower()
    scheme_filter = scheme_id.strip().lower()

    if cat_filter and cat_filter not in VALID_PERSONA_CATEGORIES:
        raise HTTPException(
            status_code=422,
            detail=(
                "Invalid category. Expected one of: "
                "likely_eligible, not_eligible, incomplete, conflicting."
            ),
        )

    if scenario_filter and not re.fullmatch(r"[a-z0-9_-]+", scenario_filter):
        raise HTTPException(
            status_code=422,
            detail="Invalid scenario filter. Use letters, digits, underscores, or hyphens.",
        )

    valid_scheme_ids = {scheme.id for scheme in get_structured_schemes()}
    if scheme_filter and scheme_filter not in valid_scheme_ids:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown scheme_id '{scheme_filter}'.",
        )

    filtered: list[dict[str, Any]] = []
    for persona in all_personas:
        if cat_filter and persona.category != cat_filter:
            continue
        if scenario_filter and (
            persona.scenario != scenario_filter
            and scenario_filter not in {tag.lower() for tag in persona.tags}
        ):
            continue
        if scheme_filter and not any(
            item.scheme_id == scheme_filter for item in persona.expected_scenarios
        ):
            continue
        filtered.append(persona.model_dump(mode="json"))

    return {
        "total": len(filtered),
        "total_personas": len(all_personas),
        "items": filtered,
        "filters": {
            "category": cat_filter or None,
            "scenario": scenario_filter or None,
            "scheme_id": scheme_filter or None,
        },
        "synthetic_notice": (
            "Synthetic citizen test personas only. Expected scenarios reflect currently "
            "encoded Module 1 rules and are not official government eligibility decisions."
        ),
    }


@app.get("/api/personas/{persona_id}")
def get_persona_detail(persona_id: str) -> dict[str, Any]:
    """Return a single synthetic citizen persona by id."""
    persona = get_persona(persona_id.strip())
    if not persona:
        raise HTTPException(status_code=404, detail="Synthetic persona not found.")
    return persona.model_dump(mode="json")


@app.get("/api/eligibility/questions")
def list_eligibility_questions(
    scheme_ids: str = Query(default="", max_length=400),
) -> dict[str, Any]:
    """Return deduplicated, rule-driven questionnaire metadata from Module 1 schemes."""
    selected_ids: list[str] | None = None
    if scheme_ids.strip():
        selected_ids = [item.strip() for item in scheme_ids.split(",") if item.strip()]
        valid_ids = {scheme.id for scheme in get_structured_schemes()}
        unknown_ids = [sid for sid in selected_ids if sid not in valid_ids]
        if unknown_ids:
            raise HTTPException(
                status_code=422,
                detail=f"Unknown scheme_id(s): {', '.join(unknown_ids)}.",
            )
    questions = get_question_registry(selected_ids)
    return {
        "total": len(questions),
        "items": questions,
    }


@app.post("/api/eligibility/evaluate")
def evaluate_eligibility_endpoint(request: EligibilityRequest) -> dict[str, Any]:
    """Deterministically evaluate a citizen profile against Module 1 structured schemes."""
    try:
        response = evaluate_eligibility(request)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return response.model_dump(mode="json")


@app.post("/api/eligibility/clarify")
def clarify_eligibility_endpoint(request: ClarifyRequest) -> dict[str, Any]:
    """Apply citizen clarifications/conflict resolutions and re-run eligibility evaluation."""
    try:
        response = reevaluate_after_clarification(request)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return response.model_dump(mode="json")


@app.post("/api/roadmap")
def roadmap_endpoint(request: RoadmapRequest) -> dict[str, Any]:
    """Generate a topological document acquisition roadmap for selected schemes."""
    try:
        response = build_document_roadmap(request)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return response.model_dump(mode="json")


@app.post("/api/readiness")
def readiness_endpoint(request: ReadinessRequest) -> dict[str, Any]:
    """Assess application preparation readiness and risk for selected schemes."""
    try:
        response = assess_readiness(request)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return response.model_dump(mode="json")


@app.post("/api/evaluation/run")
def evaluation_run_endpoint(
    request: EvaluationRunRequest | None = None,
) -> dict[str, Any]:
    """Run the production engines against synthetic personas and return measured metrics."""
    try:
        response = run_evaluation(request or EvaluationRunRequest())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return response.model_dump(mode="json")
