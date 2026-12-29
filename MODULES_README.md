# Sevarth — Module Build & Teammate Handoff README

> **Hackathon**: Incursion | **Problem**: GW-2 (Glass Wall) | **Objective**: Complete, explainable citizen journey from plain-language questionnaire to deterministic eligibility, document readiness, and evaluation.

---

## 1. Existing Stack & Guardrails (Do Not Break or Migrate)

- **Frontend**: Next.js 16 + React 19 + Tailwind CSS v4 + TypeScript (`frontend/`)
- **Backend**: FastAPI + Python + Pydantic (`backend/`)
- **Catalog / Existing Features**: `dataset.csv`, `/api/meta`, `/api/schemes*`, `/api/suggest`, `/api/chat` (Sahayak RAG), `/api/ocr`, `/api/sms-alert`, and existing pages (`/`, `/sahayak`, `/schemes/[slug]`, `/profile`) — **untouched and fully working**.
- **Core Rules**:
  - **Python decides eligibility deterministically.** Never use Gemini/LLM for eligibility decisions.
  - **4 exact statuses**: `likely_eligible`, `not_eligible`, `incomplete`, `conflicting`.
  - **Never invent rules, waiting periods, or document requirements.** Unverified waiting periods stay `null`.
  - **Disclaimer**: Always surface *"Guidance only, not a promise of eligibility."*

---

## 2. Sequential Progress Completed (Modules 1 → 4)

### Module 1 — Structured Scheme Rules & Dataset
- **Created**:
  - `backend/app/scheme_rules.py` (`SchemeDefinition`, `SchemeRule`, `SchemeDocument`, `load_all_schemes()`, `get_structured_schemes()`, `get_structured_scheme()`)
  - `backend/app/schemes/` (8 official-source JSON files):
    - **Central (4, `state: null`)**: `pm_kisan.json`, `pm_surya_ghar.json`, `ayushman_bharat_pmjay.json`, `pm_ujjwala_2.json`
    - **Maharashtra State (4, `state: "Maharashtra"`)**: `majhi_ladki_bahin.json`, `panjabrao_deshmukh_hostel.json`, `rajarshi_shahu_merit_sc.json`, `cmegp_maharashtra.json`
  - `backend/tests/test_scheme_rules.py` (7 tests)
- **Key Contract**:
  - Supported rule operators: `eq`, `lte`, `gte`, `in`.
  - Document dependency validation + cycle detection via `graphlib.TopologicalSorter`.
  - Canonical 23 rule fields:
    `admission_mode`, `age`, `category`, `citizenship`, `class_10_percentage`, `course_type`, `current_education_level`, `gender`, `has_electricity_connection`, `has_existing_lpg_connection`, `income`, `is_income_tax_payer`, `is_institutional_landholder`, `is_new_enterprise`, `is_nri`, `is_student`, `owns_cultivable_land`, `owns_house_with_roof`, `pmjay_pathway_eligible`, `pmuy_eligible_household_category`, `prior_pmegp_cmegp_benefit`, `prior_solar_subsidy`, `state`.

### Module 2 — Synthetic Citizen Personas
- **Created / Modified**:
  - `backend/app/personas.py` (`PersonaDefinition`, `PersonaConflict`, `PersonaDocumentHeld`, `PersonaExpectedScenario`, `get_personas()`, `get_persona()`)
  - `backend/app/personas.json` (**18 synthetic personas**: `7` `likely_eligible`, `4` `not_eligible`, `4` `incomplete`, `3` `conflicting` covering all 8 schemes)
  - `backend/app/main.py` — added `GET /api/personas` (filters: `category`, `scenario`, `scheme_id`) and `GET /api/personas/{persona_id}`
  - `frontend/lib/types.ts` & `frontend/lib/api.ts` — added Persona TypeScript types + `fetchPersonas()`, `fetchPersona()`
  - `backend/tests/test_personas.py` (4 tests)

### Module 3 — Citizen Questionnaire UI (`/check`)
- **Created / Modified**:
  - `frontend/app/check/page.tsx` — route `/check`
  - `frontend/components/check-client.tsx` — 6-step dynamic questionnaire (Steps 1–5 derived from `GET /api/eligibility/questions`, Step 6 Review & Conflict Resolution)
  - `frontend/components/check-results.tsx` — grouped results UI (`Likely Eligible`, `Needs More Information`, `Conflicting Information`, `Not Eligible`, plus collapsible other-state `not_applicable`)
  - `frontend/components/site-header.tsx` — added **Check Eligibility** link (`/check`) in primary nav
  - `frontend/lib/types.ts` & `frontend/lib/api.ts` — added `fetchEligibilityQuestions()`, `evaluateEligibility()`, and eligibility TS types
- **Key Features**:
  - Conditional questions (e.g. student fields only appear if `is_student === true`, land fields if `owns_cultivable_land === true`, solar fields if `owns_house_with_roof === true`).
  - Explicit **"Not sure / I don't know"** on every question (stored in `unknown_fields`, never coerced to `0`/`false`/`""`).
  - Optional **"Demo: Load Sample Persona"** bar at top of `/check` loads any of the 18 personas with unknowns & conflicts preserved.
  - Inline conflict confirmation & **"Complete Missing Information"** jump-back + live re-evaluation.

### Module 4 — Deterministic Eligibility Engine
- **Created / Modified**:
  - `backend/app/eligibility_models.py` (`CitizenProfile`, `ConflictSourceValue`, `FieldConflict`, `EligibilityRequest`, `ConditionResult`, `FollowUpQuestion`, `SchemeEligibilityResult`, `EligibilityResponse`)
  - `backend/app/eligibility.py` (`get_question_registry()`, `evaluate_single_scheme()`, `evaluate_eligibility()`)
  - `backend/app/main.py` — added `GET /api/eligibility/questions` and `POST /api/eligibility/evaluate`
  - `backend/tests/test_eligibility.py` (7 tests, including verifying all 18 personas × all 8 schemes)
- **Status Priority** (strict order):
  1. `not_eligible` (any known failed condition, or all conflicting values fail)
  2. `conflicting` (no known failure, unresolved conflict splits pass/fail)
  3. `incomplete` (no failure/conflict, at least one missing/unknown rule field — or empty rules)
  4. `likely_eligible` (all encoded rules pass)
- **State Applicability**: Central schemes always evaluate; Maharashtra State schemes evaluate as applicable when `state` is `"Maharashtra"`, unknown, or conflicting, and move to `grouped.not_applicable` (`applicable: false`) when `state` is clearly another state.

---

## 3. How to Run & Test Locally

Run from the **repository root** (`_kuroshio_dyp`):

```bash
# 1. Start Backend (FastAPI on port 8000)
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --reload --port 8000

# 2. Run All Backend Tests (expected: 24 passed)
python -m pytest -v backend/tests/

# 3. Start Frontend (Next.js on port 3000, in another terminal)
npm run dev --prefix frontend

# 4. Frontend TypeScript & Lint Checks
./frontend/node_modules/.bin/tsc -p frontend/tsconfig.json --noEmit
npm run lint --prefix frontend
```

**Live URLs to Verify**:
- Citizen Flow: `http://localhost:3000/check`
- Backend API Docs: `http://127.0.0.1:8000/docs`
- Personas API: `http://127.0.0.1:8000/api/personas`
- Question Registry API: `http://127.0.0.1:8000/api/eligibility/questions`

---

## 4. Next Modules in Sequence (For Teammates / AI Prompts)

Use these exact existing files/contracts when building Modules 5–8:

1. **Module 5 — Inline Follow-Up Questions & Conflict Resolution Polish**
   - Extend [check-results.tsx](frontend/components/check-results.tsx) so missing fields in **"B. Needs More Information"** can be answered inline (plus custom corrected-value input for conflicts) and re-submitted directly to `POST /api/eligibility/evaluate` without leaving the results view.
2. **Module 6 — Document Dependency Roadmap (`backend/app/roadmap.py` + `POST /api/roadmap`)**
   - Reuse `SchemeDefinition.documents` (`id`, `name`, `dependencies`, `waiting_period_days`, `waiting_period_note`) from `backend/app/scheme_rules.py` and `PersonaDocumentHeld` (`id`, `confirmed`, `expires`, `name_on_document`) from `backend/app/personas.py`.
   - Use Python stdlib `graphlib.TopologicalSorter` so prerequisites (e.g. `aadhaar_card` → `domicile_certificate` / `income_certificate` / `caste_certificate` / `bank_passbook`) always appear first; expired or unconfirmed documents must not count as ready.
3. **Module 7 — Readiness Check & Tracker (`backend/app/readiness.py` + `POST /api/readiness`)**
   - Use `rapidfuzz` (add to `backend/requirements.txt`) with similarity threshold `85` on `name_on_document` vs `full_name`, validate expired/unconfirmed/missing documents, compute `round(100 * valid_documents / required_documents)`, and compute Risk (`High` / `Medium` / `Low`).
4. **Module 8 — Accuracy & Evaluation Report (`backend/evaluate_personas.py` + `frontend/app/evaluation/page.tsx`)**
   - Run all 18 personas in `backend/app/personas.json` through `evaluate_eligibility()` vs `/api/suggest` baseline and display live computed metrics (never hardcoded numbers).

---

## 5. Safe `git add` Before Pushing (Exclude Cache Files)

Do **not** commit `__pycache__/` or `.pytest_cache/`. Stage only source, data, docs, and test files:

```bash
git add \
  MODULES_README.md \
  backend/app/main.py \
  backend/app/scheme_rules.py \
  backend/app/schemes/ \
  backend/app/personas.py \
  backend/app/personas.json \
  backend/app/eligibility_models.py \
  backend/app/eligibility.py \
  backend/tests/test_scheme_rules.py \
  backend/tests/test_personas.py \
  backend/tests/test_eligibility.py \
  frontend/app/check/page.tsx \
  frontend/components/check-client.tsx \
  frontend/components/check-results.tsx \
  frontend/components/site-header.tsx \
  frontend/lib/types.ts \
  frontend/lib/api.ts
```

updated