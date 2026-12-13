"""One-time, read-only import of the previous Supabase snapshot store."""
import json
from datetime import datetime, timezone

from app.services import trend_store as store
from app.services.supabase_service import admin_client


def stamp(value):
    return datetime.fromisoformat(value).astimezone(timezone.utc).isoformat() if value else None


def migrate(client):
    def records(name, order):
        start = 0
        while True:
            batch = client.table(name).select("*").order(order).range(start, start+499).execute().data
            if not batch:
                return
            yield from batch
            start += len(batch)

    store.initialize()
    with store.connection(True) as db:
        if db.execute("select count(*) from sources").fetchone()[0]:
            raise RuntimeError("Local cache already initialized. Refusing to overwrite.")
        for row in records("pod_trend_sources", "id"):
            db.execute("insert into sources values(?,?,?,?,?,?)", (
                row["id"], stamp(row["last_attempt"]), stamp(row["last_success"]), row["period"],
                row["failed"], json.dumps(row["events"] or [])))
        for row in records("pod_trends", "id"):
            db.execute("insert into topics values(?,?,?,?,?)", (row["id"],row["source"],row["term_key"],
                       row["first_seen"],row["appearances"]))
        for row in records("pod_trend_observations", "trend_id"):
            db.execute("insert into sightings values(?,?,?,?,?,?)", (row["trend_id"],stamp(row["fetched_at"]),
                       row["snapshot_day"],row["term"],row["category"],json.dumps(row)))
        if db.execute("""select count(*) from topics t where appearances !=
            (select count(*) from sightings s where s.id=t.id)""").fetchone()[0]:
            raise RuntimeError("Incomplete history")
        print("Imported topics and observations:", tuple(db.execute(
            "select (select count(*) from topics), (select count(*) from sightings)").fetchone()))


if __name__ == "__main__":
    migrate(admin_client())
