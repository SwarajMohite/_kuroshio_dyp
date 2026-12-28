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

The frontend's ignored `frontend/.env.local` can contain `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The public anon key is used only by the browser Supabase client. When anonymous Auth is enabled, saved profile fields, document names, scheme IDs, and checklists are mirrored into the signed-in user's `user_metadata`; no SQL migration or custom table is required. If Supabase Auth is unavailable, the UI reports that data remains browser-local.

No document file is uploaded or stored. Do not enter real sensitive citizen information in this prototype.

## Data and assistant boundaries

The supplied CSV is treated as a catalog source, not as verified current government guidance. The API labels its coverage counts as dataset records. Search filters use available fields; the CSV does not have a dedicated state/UT field. The Sahayak endpoint retrieves matching text from the CSV and returns excerpts with citations. It does not decide eligibility, create missing scheme rules, or invent document requirements.
