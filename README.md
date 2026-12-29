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

Authentication is provided directly by Supabase Auth in the frontend; FastAPI serves the scheme API and is not an authentication proxy. The ignored `frontend/.env.local` contains `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The anon key is public; never put a service-role key in frontend code. Supabase Auth stores password hashes in its protected `auth.users` schema; passwords are not readable or stored in Sevarth.

Saved profiles, document metadata, schemes, checklists, and assistant responses are stored as owner-scoped rows in the `public.citizen_workspace_items` table; guest saves stay in that browser. The app uses the authenticated user's JWT and row-level security (RLS), never a service-role key. Existing workspace data in Auth `user_metadata` is migrated into this table on sign-in. If the table is unavailable, the app reports that and temporarily falls back to Auth metadata.

Create the table once in Supabase **Table Editor** (no source `.sql` file): `user_id` (uuid), `collection` (text), `item_id` (text), `sort_order` (int4, default 0), `payload` (jsonb), and `updated_at` (timestamptz, default `now()`). Set the composite primary key to `(user_id, collection, item_id)`, enable RLS, and add authenticated SELECT, INSERT, UPDATE, and DELETE policies that restrict rows to `auth.uid() = user_id` (use that condition for `USING` and/or `WITH CHECK` as appropriate). This policy is required; do not expose the table to anonymous access.

The configured Supabase project currently requires email confirmation (`mailer_autoconfirm` is off). Until an account confirms, password sign-in is intentionally rejected. To receive messages, configure a real SMTP provider and correct Site URL / Redirect URLs in Supabase Auth settings. For a controlled local demo only, disabling **Confirm email** in the Email provider settings allows immediate password sign-in; no frontend code can securely change this project-wide setting. The UI exposes resend and confirmation errors.

Document uploads are stored in a **private Supabase Storage bucket** (default name `citizen-documents`); the signed-in user's workspace stores the file path and OCR metadata. In the Supabase dashboard, create the private bucket and add authenticated-user policies limited to paths whose first folder is that user's ID. Allow upload, read (for short-lived signed links), and delete only; do not enable public access. No SQL files or service-role key are required. Uploads accept PDF, JPEG, or PNG up to 8 MB, require the in-app consent checkbox, and are sent to the configured OCR service. If the bucket or its policies are missing, upload fails visibly. Do not upload real Aadhaar, bank, or other sensitive citizen documents; use demo or redacted files only.

## Data and assistant boundaries

The supplied CSV is treated as a catalog source, not as verified current government guidance. The API labels its coverage counts as dataset records. Search filters use available fields; the CSV does not have a dedicated state/UT field. The Sahayak endpoint retrieves matching text from the CSV and returns excerpts with citations. It does not decide eligibility, create missing scheme rules, or invent document requirements.
