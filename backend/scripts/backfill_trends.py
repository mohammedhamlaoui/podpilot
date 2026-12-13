"""Download missing US Wikipedia reports, then import independently and idempotently."""
import json
import sys
import time
from datetime import date, timedelta

import httpx
from app.services import trend_store as store
from app.services.public_signals import HEADERS, wiki_url, wiki_entries, json_response


def run(download_only=False):
    end = date.fromisoformat(store.previous("wiki"))
    cache = store.path().parent / "wiki-import"
    cache.mkdir(mode=0o700, exist_ok=True)
    with store.connection() as db:
        known = {r[0] for r in db.execute("select distinct day from sightings join topics using(id) where source='wiki'")}
    missing = []
    unavailable = []
    with httpx.Client(headers=HEADERS, timeout=20) as client:
        for i in range(90):
            day = end - timedelta(days=i)
            if day.isoformat() in known:
                continue
            file = cache / (day.isoformat() + ".json")
            try:
                if not file.exists():
                    time.sleep(1.1)
                    response = client.get(wiki_url(day))
                    if response.status_code == 429:
                        print("Rate limited. Resume later.")
                        return 1
                    if response.status_code == 404:
                        print(day, "unavailable from Wikimedia",flush=True)
                        unavailable.append(day)
                        continue
                    body = json_response(response)
                    wiki_entries(body, day)
                    tmp = file.with_suffix(".tmp")
                    tmp.write_text(json.dumps([store.utcnow().isoformat(), body]))
                    tmp.replace(file)
                if not download_only:
                    stamp, body = json.loads(file.read_text())
                    rows = wiki_entries(body, day)
                    store.import_wiki_day(day, stamp, rows)
                    file.unlink()
                print(day, "cached" if download_only else "imported", flush=True)
            except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError) as error:
                print(day, type(error).__name__, flush=True)
                missing.append(day)
                if len(missing) >= 5:
                    break
    if not download_only:
        print("Profiles indexed", store.index_profiles(),flush=True)
    print("Unavailable dates", len(unavailable), "errors",len(missing))
    return int(bool(missing))


if __name__ == "__main__":
    store.initialize()
    raise SystemExit(run("--download-only" in sys.argv))
