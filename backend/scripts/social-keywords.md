# Social keyword discovery

Search links send only the selected public term to Pinterest or TikTok when clicked.
TikTok search does not import data.

For approved free commercial display of Pinterest US growing keywords, supply
PINTEREST_TRENDS_TOKEN to the API container through server secrets (Pinterest
OAuth user_accounts:read). Leave unset without permission. Never use a VITE variable.
The existing scripts.update_discovery worker fetches once per UTC day and retries
on subsequent hourly runs after failures. Renew the token before expiry.
GET /api/trends/pinterest requires login and reads only the local SQLite cache.
Check Trending Now with All sources. The panel is independent of POD counts.
