"""Optional approved Pinterest US trends. Only the scheduled worker calls Pinterest."""
import json
import os
from datetime import datetime, timedelta

import httpx

from app.services import trend_store as store

URL = "https://api.pinterest.com/v5/trends/keywords/US/top/growing"


def enabled():
    return bool(os.getenv("PINTEREST_TRENDS_TOKEN", "").strip())


def refresh():
    token = os.getenv("PINTEREST_TRENDS_TOKEN", "").strip()
    if not token:
        return
    response = httpx.get(URL, headers={"Authorization": f"Bearer {token}"}, timeout=15)
    response.raise_for_status()
    rows = response.json()["trends"]
    if not isinstance(rows, list) or not rows:
        raise ValueError("Missing Pinterest keywords")
    unique = {}
    for row in rows[:50]:
        word = row["keyword"]
        if not isinstance(word, str) or not word.strip() or len(word) > 150 or not word.isprintable():
            raise ValueError("Invalid Pinterest keyword")
        unique.setdefault(word.strip().casefold(), word.strip())
    now = store.utcnow().isoformat()
    with store.connection(True) as db:
        db.execute("update sources set events=?,success=?,period=?,failed=0 where source='pinterest'",
                   (json.dumps(list(unique.values())), now, now[:10]))


def cached():
    if not enabled():
        return {"state": "disabled", "items": []}
    with store.connection() as db:
        row = db.execute("select * from sources where source='pinterest'").fetchone()
    if not row or not row["success"]:
        return {"state": "error" if row and row["failed"] else "pending", "items": []}
    stale = store.utcnow() - datetime.fromisoformat(row["success"]) > timedelta(hours=26)
    return {"state": "stale" if stale or row["failed"] else "ready",
            "updated": row["success"], "items": json.loads(row["events"])}
