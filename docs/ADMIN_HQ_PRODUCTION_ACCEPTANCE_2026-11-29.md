# PodPilot Admin HQ production acceptance — 2026-11-29

## Outcome

The existing Admin HQ is deployed at `https://admin.podpilot.space` on the
Oracle VPS. HTTPS, the Owner login path, server-side authorization, and several
live read-only dashboard views were verified. The deployment is operational,
but the complete requested feature set is **not yet accepted**: Paddle/provider
configuration and several authoritative financial, storage, and system metrics
are unavailable in the production Admin HQ.

## Release and architecture

- Source: `admin-frontend/src/App.tsx`, `admin-frontend/src/UserWorkspace.tsx`,
  `admin-frontend/src/api.ts` and `admin-frontend/src/components.tsx`.
- Backend: existing FastAPI service, principally
  `backend/app/api/admin/routes.py`, `backend/app/api/admin/auth.py`, and
  `backend/app/services/admin_data_service.py`.
- Release branch: `codex/admin-production-release`; release commit `45b2440a`.
- Static release: `/opt/podpilot/admin-static/releases/admin-20261129-01`,
  exposed through `/opt/podpilot/admin-static/current` in the existing Caddy
  container. No second API or database was created.
- API image: `podpilot-api:admin-hq-20261129-01`, based on the previously
  running `podpilot-api:billing-grace-354661300006403d` with only the patched
  Admin HQ authentication module overlaid.
- DNS: Cloudflare `A` record `admin.podpilot.space` -> `132.145.30.172`,
  DNS only, matching the existing API record pattern. Caddy obtained a Let's
  Encrypt certificate.
- Supabase Auth: exact `https://admin.podpilot.space` redirect URL added. The
  previous omission sent Google sign-in to the default customer Site URL.

## Already implemented and retained

- Separate Admin HQ React application with Overview, Users, Designs, Uploads,
  AI, Billing, Affiliates, Analytics, Settings, and Security/Audit navigation.
- Supabase Auth identity validation, an active Owner principal by immutable
  user ID, TOTP MFA, a hashed HttpOnly/Secure/SameSite-Strict admin session,
  exact Origin and CSRF checks for mutations, session expiry and audit records.
- Paginated read models for users, subscriptions, designs, uploads, AI usage,
  and affiliate accounts. Missing financial metrics display unavailable rather
  than fabricated values.

## Changed

- Added per-Owner rate limits for admin session exchange (5/minute) and
  state-changing admin requests (20/minute). The deployment runs one API
  container, so the existing in-memory limiter is applicable to this topology.
- Added the admin Caddy virtual host, a read-only static mount, SPA fallback,
  HTTPS security headers, noindex, and the production image reference.
- Added the exact Supabase Auth redirect URL; the customer Site URL was not
  changed.

## Admin API surface

All paths below use the existing `https://api.podpilot.space` backend and the
`/api/admin` prefix. The session exchange and Owner eligibility routes verify
the Supabase bearer token; the remaining routes require the Owner session and
capability checks.

- Auth: `/owner-eligibility`, `/session` (POST, GET, DELETE).
- Overview and health: `/overview`, `/health/integrations`.
- Users: `/users`, `/users/{user_id}`,
  `/users/{user_id}/records/{kind}`, plus scoped notes, device revoke,
  suspension/reactivation, session revoke, and recovery actions.
- Billing: `/billing/subscriptions`, `/billing/transactions`,
  `/billing/refunds`.
- Designs and uploads: `/designs`, `/designs/{design_id}`,
  `/designs/{design_id}/preview`, `/designs/{design_id}/deletion-preview`,
  `/uploads`, `/uploads/{job_id}`.
- Operations: `/ai/usage`, `/affiliates/overview`,
  `/affiliates/accounts`, `/analytics`, `/settings`,
  `/settings/{key}`, `/notifications`, `/search`.
- Security: `/security/audit-logs`, `/security/events`,
  `/security/sessions`, `/security/sessions/{session_id}/revoke`.

## Verification results

| Check | Result |
| --- | --- |
| Admin hostname and HTTPS | HTTP 200; valid public TLS certificate |
| SPA deep link `/users` | HTTP 200 |
| Security response headers | CSP, HSTS, X-Frame-Options, X-Robots-Tag present |
| Customer website and API health | HTTP 200 / HTTP 200 after deploy |
| Owner login | Google returned to Admin HQ; Owner dashboard opened |
| MFA | One verified TOTP factor on Owner account; resulting session `aal2` |
| New tab session persistence | Authenticated Admin HQ opened in a second tab |
| Live data | Overview showed 74 users, 3 active subscriptions, 594 designs at test time |
| User search | Search returned 2 matching users; no UI error |
| Admin sections | Billing, Affiliates, Designs, Uploads, AI, Analytics, Settings, Security rendered |
| Audit data | Security page displayed audit rows; session creation audit entries exist |
| Unauthenticated API access | Overview, users, billing subscriptions returned HTTP 401 |
| Disposable customer Owner eligibility | HTTP 403 |
| Disposable customer session exchange | HTTP 403; test user removed |
| Cross-origin preflight | Admin origin allowed; unrelated origin HTTP 400 |
| Anonymous database access | Admin principal, session and audit tables denied by Supabase |
| Frontend credential scan | No backend secret values present in built assets |
| Build and regression tests | Vite build passed; 28 relevant backend tests passed |

The logout, expired-session, CSRF, and admin mutation controls were reviewed
in code and/or unit tests; they were not all exercised against the live Owner
session because that would revoke or mutate the current production session.
No real payment, refund, subscription, customer balance, or real customer
record was changed for this acceptance run.

## Remaining blockers and limitations

1. The production Admin HQ health view reports Paddle, OpenRouter, and Gemini
   unconfigured. The current API container environment exposes only
   `PADDLE_ENVIRONMENT` among `PADDLE_*` settings. This deployment did not
   enable or change customer billing.
2. MRR, ARR, gross revenue, and approved refunds are deliberately unavailable
   until a verified Paddle financial ledger is populated/reconciled. The
   transactions and refunds tabs displayed no records during the live check.
3. Oracle block-volume capacity, committed/pending reservations, R2 usage,
   provider allocation, CDN delivery health, and detailed background-task
   diagnostics are not available as authoritative Admin HQ metrics in this
   release. The current health view mainly checks configuration presence.
4. Live logout, expired Owner session, and mutation/audit behavior were not
   exercised with the real Owner session. Relevant code and regression tests
   passed; an isolated staging Owner session would permit these destructive
   session tests without interrupting the production Owner.
5. The in-memory rate limiter is suitable for the current single API container
   only. A shared store is required before horizontally scaling the API.

## Rollback

Backups are in `/opt/podpilot/backups/admin-20261129-01/`. To roll back the
Admin HQ release, restore that directory's `compose.oracle.yml` and
`Caddyfile.oracle` to `/opt/podpilot/deploy/`. **Before** recreating the API,
set `api.image` in the restored Compose file to the previously running image
`podpilot-api:billing-grace-354661300006403d`; the backed-up file's
`podpilot-api:local` tag refers to a different older image. Then run
`docker compose -p deploy -f /opt/podpilot/deploy/compose.oracle.yml up -d
--no-deps --no-build --force-recreate api caddy`. Remove the admin DNS record
if the application should no longer be reachable. Preserve admin audit tables
and customer data.
