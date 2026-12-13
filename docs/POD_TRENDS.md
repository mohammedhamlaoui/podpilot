# PodPilot POD Trends

The authenticated dashboard at /dashboard/trends reads a shared daily Supabase cache for all plans. The only external data source is the [public Google Trends US Trending Now RSS feed](https://trends.google.com/trending/rss?geo=US). No data API keys, paid API subscriptions, AI requests or new hosting services are required. The optional Listing Doctor link only transfers text. Opening it does not submit a review. Normal rules apply if the user separately runs Listing Doctor.

## Setup

1. Use the existing configured backend with a development or staging Supabase project. Verify the database target. Run [migration_pod_trends.sql](migration_pod_trends.sql) once as the migration owner. This is the initial schema for a project without trend tables, replacing the earlier unshipped draft. Do not apply it over an older draft schema.
2. Restart FastAPI. Use the same backend environment and Supabase service-role settings for the worker. No Trends environment variables are required.
3. From the repository root in PowerShell, run the first refresh.

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m scripts.refresh_pod_trends
```

4. Sign in and open /dashboard/trends. Compare the observed dates and traffic labels with the feed. A successful import can have zero matching searches.
5. On an existing machine schedule the same Python module once daily, for example at 12:00 UTC, with backend as its working directory. Use the existing virtual environment, keep credentials out of the command line and monitor exit status. The Oracle deployment uses deploy/podpilot-trends.service and deploy/podpilot-trends.timer installed under /etc/systemd/system. Run systemctl daemon-reload and systemctl enable --now podpilot-trends.timer after installation. Use systemctl start podpilot-trends.service for the first import and journalctl -u podpilot-trends.service for logs.

A database update claims one refresh per UTC date, including across simultaneous worker processes. The public GET has a 15-second network timeout and up to three attempts for transient errors, with backoff and bounded Retry-After handling. A failed refresh returns nonzero and preserves the previous successful snapshot. Subsequent invocations that day skip network access. The next UTC date permits another attempt. The dashboard warns when a successful snapshot is more than 24 hours old. A valid feed without matching terms records a successful day with an empty default view.

## Meaning and limitations

Only RSS title text is considered for POD matching. Terms are deduplicated using normalized case and whitespace. The newest publication wins within a snapshot. Only validated US items with readable titles and timezone-aware publication dates enter storage. The worker rejects empty or malformed feeds and publications older than seven days or more than ten minutes ahead of its clock. Optional approximate traffic is retained as a string. Missing or invalid buckets remain unavailable. News links are validated and never fetched by the importer.

All valid terms are stored for history. Only matches to the deterministic category rules in backend/app/services/pod_trends.py appear in results. Exclusions suppress some sensitive stories and utility queries. This heuristic can miss relevant terms or include unrelated ones. Keyword matching provides neither rights clearance nor verified POD market demand.

New means one recorded snapshot for the term. Recurring means two or more distinct UTC snapshots in the complete stored history, even if they cover the same ongoing story. A daily sample misses short-lived searches. Neither label measures growth, exact volume, competition or sales. The first import cannot establish prior appearances. The archive is relative to the most recent successful snapshot. Each result shows its own observation and source publication dates.

## Cache API and access

All GET routes require a PodPilot bearer session and use the existing shared 60-requests-per-user-per-minute limit when rate limiting is enabled. No HTTP refresh route exists. RLS and explicit grants restrict database access and RPC execution to server roles. Saving the source timestamp, terms and observations is one transaction. Historical rows are retained. Monitor storage on the existing Supabase project.

- GET /api/trends defaults to the latest daily snapshot. Optional filters are country=US, source=google, category and days=1, 7, 30 or 90. Returns up to 60 matches sorted by last sighting and term.
- GET /api/trends/{uuid} defaults to 90 days of evidence.
- GET /api/trends/categories lists supported categories.
- GET /api/trends/sources lists the public source and country.

## Local verification

From the repository root with PYTHONPATH set to the absolute backend directory, run the backend Python interpreter with `-m pytest backend/tests/test_pod_trends.py`. Run `node backend/tests/pod_trends_db.cjs` with @electric-sql/pglite available for isolated PostgreSQL tests. Run `python frontend/tests/pod_trends_browser.py` with frontend dependencies and Playwright Chromium installed. Unit and browser tests use fixtures only.
