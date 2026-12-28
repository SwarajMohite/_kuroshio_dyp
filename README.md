# Sevarth

Sevarth helps citizens browse scheme records, review the information supplied for a scheme, prepare a document checklist, and ask Sahayak questions grounded in that record.

## Local development

The Next.js frontend runs on port `3000`. The FastAPI service runs on port `8000` and reads `dataset.csv` from the repository root.

```powershell
# Terminal 1: API
$python = Join-Path $env:LOCALAPPDATA 'Sevarth\.venv\Scripts\python.exe'
& $python -m uvicorn backend.app.main:app --reload --port 8000

# Terminal 2: frontend
npm.cmd run dev --prefix frontend
```

The frontend's ignored `frontend/.env.local` contains `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and optionally `NEXT_PUBLIC_SUPABASE_DOCUMENTS_BUCKET` (defaults to `citizen-documents`). The anon key is a public client key; never put a service-role key in frontend code. Saved profile fields, document metadata, scheme IDs, and checklists are mirrored into the signed-in user's Supabase Auth `user_metadata`, stored in Supabase Postgres. No custom SQL file or table is created.

Document binaries use a **private Supabase Storage bucket**, not a database column. In the Supabase dashboard, create a private `citizen-documents` bucket and add authenticated-user policies limited to paths whose first folder is that user's ID; allow only required upload, read, and delete actions. Do not enable public access. Until the bucket and policies exist, uploads will fail visibly; metadata-only document records still work. The prototype requires explicit consent and limits uploads to demo-safe/redacted files. Do not upload real Aadhaar, bank, or other sensitive citizen documents.

## Data and assistant boundaries

The supplied CSV is treated as a catalog source, not as verified current government guidance. The API labels its coverage counts as dataset records. Search filters use available fields; the CSV does not have a dedicated state/UT field. The Sahayak endpoint retrieves matching text from the CSV and returns excerpts with citations. It does not decide eligibility, create missing scheme rules, or invent document requirements.
