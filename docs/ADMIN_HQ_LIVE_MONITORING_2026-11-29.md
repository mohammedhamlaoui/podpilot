# Admin HQ LIVE monitoring acceptance — 2026-11-29

## Deployed

- Frontend and API revision: `57f984c5` on `codex/admin-production-release`.
- API image: `podpilot-api:admin-hq-57f984c5`; static release: `admin-57f984c5`.
- The existing API, Caddy, database, website, and CDN Worker remained in place.
- LIVE Paddle API key and active destination secret are stored only in the VPS root-owned backend environment file (mode `0600`). The new secret was taken from the replacement notification file. Checkout is explicitly disabled.
- Eight active LIVE prices were verified and mapped: Redbubble and TeePublic monthly/annual, Bundle monthly/annual, and 1,000/10,000 AI credits. No Paddle catalog objects or customer financial records were created or changed.

## Verified results

- Frontend production build passed; backend suite: **124 passed, 40 subtests passed**.
- LIVE Paddle read-only API: **25 transactions**, **0 completed**, **$0.00 completed gross USD in this account**. The Admin HQ now lists the sanitized LIVE transactions separately from the local webhook ledger.
- Paddle adjustments API: **HTTP 403**. Approved refunds and net revenue remain unavailable.
- Paddle subscriptions API: **0** for active, past_due, canceled, paused, and trialing filters. Local database has **3 active rows**: one has a Paddle subscription reference, two do not; all have a 2099 end date. MRR/ARR remain unavailable until these records are reconciled. No rows were changed.
- Oracle monitoring mount: total **157,396,975,616 B**, free **149,326,753,792 B**, used **380,928 B** at the check. The API has a read-only mount for statvfs.
- R2 inventory: **3 objects, 0 B**. Reservation ledger: **104 historical records**; current Oracle and R2 committed and pending amounts are **0 B**. Ledger and physical inventory are displayed as separate sources.
- CDN Worker: host reachable, `/health` returns **404** because the Worker has no health route. Object delivery remains unverified.
- HTTPS: admin site, customer site, API health all **HTTP 200** with valid TLS. Admin storage and LIVE transaction routes reject anonymous requests with **HTTP 401**. Invalid Paddle webhook signature rejected with **HTTP 401**. API container healthy. Owner session and both Admin HQ views were verified on the preceding revision; the final browser session expired before repeat Owner UI verification.
- Production frontend bundle was scanned: neither the LIVE Paddle key nor webhook secret is present.

## Outstanding acceptance blockers

1. Grant the existing Paddle key read access to adjustments, or provide another authorized read-only source, to reconcile refunds and net revenue. No new product or price is needed.
2. Reconcile the three local active subscription rows against the LIVE account before reporting MRR or ARR. A Paddle 404 alone is not proof of cancellation.
3. Configure an approved R2 storage cap if a cap is intended; Admin HQ marks it unavailable until set.
4. Add a non-sensitive CDN health route or verify a signed object delivery. A 404 at `/health` establishes reachability only.
5. Repeat the final Owner browser UI check after sign-in. Authorization tests and anonymous rejection passed, but this final revision's logged-in browser view was not observed.

## Rollback

Backups for this release are in `/opt/podpilot/backups/admin-57f984c5/`. Restore its `compose.oracle.yml` to `/opt/podpilot/deploy/compose.oracle.yml`, restore its root-owned `backend.env` to `/etc/podpilot/backend.env` with mode `0600`, point `/opt/podpilot/admin-static/current` to the preceding static release, then recreate only `api` and `caddy` with the existing Compose file. The previous image `podpilot-api:admin-hq-e11a029d` remains available. No database rollback is required.
