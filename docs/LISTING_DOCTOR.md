# PodPilot Listing Doctor

## Local setup

Use an isolated Supabase project with the existing PodPilot schema and auth configuration.
Apply [migration_listing_doctor.sql](migration_listing_doctor.sql) once as the migration owner.
It adds owner-scoped report storage and a service-only quota table and RPC.
The API validates snapshots and supplies the owner from the existing Supabase session.
Browser roles cannot insert reports directly. Saved scores are advisory and must never
be used to determine access, credits or billing.

Keep existing backend and frontend environment files. No new variables are needed.
In backend/.env set AI_LISTING_PROVIDER=openrouter, OPENROUTER_API_KEY and OPENROUTER_MODEL
to a text-capable model that follows JSON instructions. Verified with google/gemini-2.5-flash-lite. Keep RATE_LIMIT_ENABLED=true.
The API uses existing SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
Use the matching VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for the frontend.
Leave VITE_API_BASE_URL empty locally to use Vite's proxy.

Run these in separate PowerShell terminals from the repo root, after installing dependencies.

    Set-Location backend
    .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

    Set-Location frontend
    npm run dev

Open http://localhost:5173/listing-doctor. Try an example, then edit and recheck.
AI receives the listing text. Guest listings are not written to database history.
Choosing signup temporarily puts the original review in sessionStorage with a one-hour
resume window. Return to Dashboard in the same tab, open the pending report and save.
History stores the input and AI output. Manual edits become a new input on reanalysis.

## Release

1. Test the migration in staging. Confirm service_role can invoke the quota function and
   the REST schema cache sees both tables. Apply the migration before shipping the API.
2. Restrict backend ingress to a trusted proxy. The Docker default trusts loopback only.
   The Oracle Compose override pins Caddy to 172.18.0.2 on the internal network and
   trusts only that address. Confirm the subnet and address match before deploying.
   The API hostname must point directly to Caddy for its peer IP to identify the visitor. Verify two different clients resolve to
   different ASGI addresses. Apply edge rate limits and request size limits as well.
3. Deploy the backend with the existing AI listing feature flag enabled. A guest has two
   provider attempts per UTC day per IP. The shared budget is 100 attempts per UTC day.
   Provider failures count toward guest attempts. Only a daily HMAC and counts persist,
   purged on the next day's quota request. Signed-in checks require platform access and
   one AI credit, with the existing refund path on provider failure.
4. Run npm run build in frontend and deploy dist with existing clean URL rules.
   Check /listing-doctor serves the prerendered HTML and the canonical URL matches.
5. Verify an anonymous review, quota rejection, signup, report save/open/delete and
   a paid recheck in staging. Verify a second account cannot read the first report.
   Test the existing checkout in Paddle sandbox and the extension against test designs.
   The optional gtag or dataLayer hooks send only event names. Signup completion
   means Supabase returned a new identity, before email verification.
6. Roll back frontend and API together if necessary. Retain the tables to preserve history.

## Repeatable checks

From the repository root with existing dependencies installed:

    $env:PYTHONPATH="$PWD/backend"
    backend\.venv\Scripts\python.exe -m pytest backend/tests -q
    node --test frontend/tests/*.mjs frontend/tests/*.cjs extension/*.test.cjs
    npm --prefix frontend run build
    python frontend/tests/listing_doctor_browser.py

The last command requires Python Playwright and Chromium. It mocks the API.
For RLS, replace the marker in backend/tests/listing_doctor_rls.sql with the migration
contents and run the combined script against an empty disposable PostgreSQL instance only.
The script creates test roles, a stub auth schema and two fixture users.
