# PodPilot AI security release

## Findings and scope

The existing API delegates bearer validation to Supabase Auth and checks marketplace access and design ownership. Existing per-process generation slots and rate counters do not coordinate replicas. Anonymous analysis lacked a challenge. The old limiter read raw forwarding headers. JSON and multipart parsing could precede application limits. Provider exceptions were interpolated into API errors and the Gemini key was sent as a query parameter.

The patch keeps credit reservations, refunds, plans and upload permissions. The shared gate runs independently of the legacy rate limiter. AI admission fails closed when the security RPC cannot be reached. A missing Turnstile configuration disables guest analysis. Signed-in analysis never needs a challenge.

## Deployment sequence

1. Apply docs/migration_ai_security.sql after docs/migration_listing_doctor.sql in staging. Only service_role can operate the RPCs. New tables contain HMAC-derived identifiers, lease IDs and expiry timestamps. Expired entries are removed during subsequent admission. Verify account controls are installed and readable by the API.
2. Create separate managed Turnstile widgets for staging and production. Restrict each to the exact frontend hosts. Configure the public site key as VITE_TURNSTILE_SITE_KEY at frontend build time. Store TURNSTILE_SECRET_KEY only on the API. Set TURNSTILE_HOSTNAMES to the matching comma-separated hostnames. The action is listing_doctor. Permit https://challenges.cloudflare.com in script-src and frame-src when using CSP.
3. Deploy the frontend first and then the API. Ensure old browser builds refresh before guest use. Verify guest verification, login, credit refunds, owner history, extension messaging and Paddle sandbox. Never ship a synthetic widget key. Roll back the API before the frontend if necessary. Leave the additive schema in place.
4. Production DNS currently points directly to Caddy for the API. Only trust the fixed proxy peer in Uvicorn. Keep the application port private. The CDN worker serves images only. Before enabling Cloudflare proxying, configure Caddy to trust only current Cloudflare source ranges, use verified client addresses, restrict origin ingress and verify two different client addresses. Maintain a rollback path and renew certificates. Do not rely on arbitrary forwarding headers.
5. Check zone WAF, bot and rate rules using zone read access. Scope AI edge limits to AI POST routes. Keep extension origins, CORS preflight, billing callbacks and uploads outside browser challenges. Check security headers on denials and normal responses. HTTPS health checks alone cannot validate edge policy.
6. Route podpilot.ai.security ERROR logs to the deployment alert sink. Alert on shared_store_unavailable and repeated_denials. AI_SECURITY_ALERTS=false lowers escalation to warning. No external notification destination is configured by this patch.

## Backend settings and defaults

AI_ALLOWED_MODELS defaults to OPENROUTER_MODEL. Keep the configured model in the comma-separated allowlist. Configure all replicas identically.

    AI_IP_RPM=40
    AI_USER_RPM=10
    AI_GUEST_RPM=3
    AI_SAVED_RPM=20
    AI_DRAFT_RPM=20
    AI_COPYRIGHT_RPM=20
    AI_DOCTOR_RPM=20
    AI_HISTORY_RPM=20
    AI_HISTORY_READ_RPM=120
    AI_HISTORY_IP_RPM=120
    AI_HISTORY_USER_RPM=60
    AI_SAVE_RPM=10
    AI_GUEST_DAILY=2
    AI_GUEST_GLOBAL_DAILY=100
    AI_USER_CONCURRENT=1
    AI_IP_CONCURRENT=5
    AI_MAX_CONCURRENT=16
    AI_BODY_TIMEOUT_SECONDS=45
    AI_TIMEOUT_SECONDS=180
    AI_DUPLICATE_SECONDS=8
    AI_DENIAL_THRESHOLD=8
    AI_COOLDOWN_SECONDS=60
    AI_SECURITY_ALERTS=true

Guest daily budgets reset at midnight UTC. Provider attempts count even on failure. Seconds and request limits are positive integers. Leases expire after the provider timeout plus 120 seconds. Watch RPC latency before scaling because admissions serialize on a database advisory lock.

## Verification

Run the backend pytest suite from the repository root with backend on PYTHONPATH. Run node backend/tests/ai_security_db.cjs with @electric-sql/pglite installed in a disposable test environment. Run the frontend build and frontend/tests/listing_doctor_browser.py with a synthetic site key only in the isolated test build. Run Node tests with --experimental-vm-modules. Browser tests mock Turnstile and provider responses. The embedded SQL test uses one database engine and does not simulate production worker load.
