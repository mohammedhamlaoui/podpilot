# Billing grace acceptance — November 28, 2026

Decision: **READY for the defined synthetic billing acceptance.** Original acceptance: **34/34 passed**. Extended production acceptance: **44/44 passed**. No real payments were made; real payment capture is outside this verification.

## Root cause and deployed correction

The previous patch image copied billing files into `/app/app`, while the actual runtime imports modules from `/srv/podpilot/app`. Its file-copy verification therefore did not establish which code Python executed. The API still used mutable `updated_at` to calculate grace, even though the database correctly persisted `past_due_since`.

The replacement image copies only the three required billing modules into `/srv/podpilot/app`. After recreating only the API, verification imported all three modules, checked their actual `__file__` locations and SHA-256 digests, checked the configured grace is three days, and executed exact-boundary tests in the deployed container.

- Source commit: `07b2f70b318dfd1895ce93484b3126e085a0ca78` on production branch `codex/new-feature`.
- API image: `podpilot-api:billing-grace-354661300006403d`.
- Image ID: `sha256:961c1e041701cffc5444ef94dd7601f79dcde0d4df91cee34d55bb25080c56db`.
- Cloudflare Pages Production deployment: `723efd11-97d0-4a58-aa57-54851ccff1fa`, status **success**, verified in the Cloudflare dashboard.
- Website and API `/healthz`: HTTP 200. Docker health: healthy.

Grace uses the persisted transition timestamp; legacy fallback is the expired period end, then the stored event timestamp, then the legacy update timestamp. Access is allowed only from the grace start up to, but excluding, start plus exactly 72 hours. Future timestamps fail closed. Every request reevaluates authorization; no scheduled revocation job is required.

Subscription summaries, upload checks and platform checks share this decision. Daily subscription AI allowance disappears at expiry; independently purchased unused credits are retained and remain spendable through the existing atomic token policy. Premium feature gates retain their existing platform requirements. No purchased credits are converted into subscription entitlements.

Billing responses use `Cache-Control: private, no-store`. Frontend cached summaries are clamped at their server-provided entitlement deadline, and the app refreshes on that deadline and browser focus. Expiration retains the provider status `past_due` while reporting access denied and payment recovery required; recovery returns the account to active access.

Older or duplicate lifecycle events are rejected atomically by the existing PostgreSQL event-ordering RPC. Canceled subscription bindings now also ignore nonterminal snapshots. Paddle requires a new subscription after final cancellation: https://developer.paddle.com/build/subscriptions/cancel-subscriptions/ . A genuinely newer successful recovery may reactivate a past-due subscription, but not a finally canceled binding.

## Audit and regression coverage

Reviewed the 25 premium route handlers in `app/api/routes.py`, all three shared premium guards, the subscription/platform/upload-check endpoints, usage increments, AI availability/reservation/refund paths, webhook dispatch/fulfillment/order checks, and PostgreSQL consumption policy. Ownership and JWT checks remain in place. Existing ownership-protected historical reads remain available according to their existing policy.

Local HTTP regressions exercise all 25 premium routes, including multipart imports/uploads, design edits/copies/deletion/status, upload jobs/sessions/queues, all three AI endpoints and trademark endpoints. Summary consistency and no-store, usage-increment denial, purchased-credit availability, exact boundary, offset/naive UTC handling, recovery and cancellation are also covered.

- Complete backend suite: **116 tests passed**.
- PostgreSQL billing tests: **8 lifecycle groups and 13 fulfillment groups passed**, using the real PostgreSQL engine in PGlite. This is an embedded single-connection engine, not a multi-session concurrency claim.
- Frontend deadline regression and Paddle payment-link regression passed; production frontend build succeeded.
- Three outdated affiliate test fixtures were updated to include the required buyer/adjustment metadata and current credit pack; production affiliate logic was not changed.

## Production tests

The original 34 checks passed with a new disposable account and HMAC-signed synthetic events delivered over HTTPS to the actual production API. This was not a Paddle-originated simulation or a paid purchase.

- All six monthly/annual subscription options and both AI packs returned HTTP 200 with the expected existing LIVE prices.
- Unsigned webhook: HTTP 401. Existing active subscriber checkout: HTTP 409.
- 1,000 and 10,000 credits were each fulfilled exactly once despite duplicate event and transaction deliveries.
- Bundle activation unlocked both platforms.
- Four-day-old past-due timestamp with a three-day grace locked both platforms and returned the exact recorded grace deadline.
- Newer recovery restored access and cleared the past-due pin.
- Scheduled cancellation retained access; final cancellation removed access without removing purchased credits.
- Synthetic credit refunds were applied exactly once.

The extended 44-check run additionally verified:

- A delayed activation preceding the payment failure cannot restore access.
- A later nonterminal snapshot cannot resurrect a canceled subscription ID.
- Subscription summary and upload-check agree on expired grace and return private/no-store.
- Expired-grace usage increment, design creation, trademark and AI draft requests return HTTP 403 before premium work.

All disposable identities, intents, subscription rows, event/credit/refund/financial mirrors and notifications created by these tests were cleaned up. Existing 21 subscription records, 41 AI usage rows, 225 intents and 371 webhook records were rechecked against the preserved cleanup snapshot. The five previously approved legacy deactivations remain unchanged; this rollout made **no changes to existing customer subscription rows or balances**.

No migration, production credential/environment-value change, DNS/firewall change, Worker change, real customer cancellation or real charge was performed. Docker environment and mounts were verified unchanged.

## Evidence and rollback

Restricted local evidence is under `C:/Users/dynast/.codex/private/legacy-cleanup-20261128T164119Z/grace-fix/`: runtime source snapshot, backend deployment report, frontend deployment record, health checks and extended acceptance results. The original 34-check acceptance is in its parent directory's `new-customer-canary.json`.

Previous API image retained: `podpilot-api:billing-lifecycle-e9a653bbf60c96d5`. Previous compose override is `/var/backups/podpilot/billing-grace-354661300006403d/compose.billing-live.yml`. Restore that image override and recreate only the API using all four existing compose files if rollback is necessary. This rollback preserves data but reintroduces the known grace bug; prefer a forward fix. Do not delete schema, files or subscription records. The prior Pages deployment `6248b070-e5a0-452f-8289-3f13510818d3` is retained for frontend rollback.
