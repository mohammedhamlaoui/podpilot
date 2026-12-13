"""Background metadata queue. Keep the hourly collection independent."""
import logging
from app.services import trend_store as store
from app.services import pinterest_trends, pinterest_oauth
from scripts import backfill_trends, wiki_metadata


def main():
    store.initialize()
    failed = False
    # The calendar clock is UTC. Use durable claims to survive manual service restarts.
    today = store.utcnow().date().isoformat()
    tasks = ["archive", "dictionary", "metadata"]
    if pinterest_trends.enabled():
        try:
            pinterest_oauth.access()
            tasks.insert(0, "pinterest")
        except Exception as exc:
            logging.warning("Pinterest renewal failed: %s", type(exc).__name__)
            store.failed("pinterest")
            failed = True
    for task in tasks:
        if task != "metadata" and store.previous(task) == today:
            continue
        if not store.claim(task):
            continue
        try:
            if task == "pinterest":
                pinterest_trends.refresh()
                continue
            if task == "archive":
                if not store.previous("wiki"):
                    continue
                if backfill_trends.run():
                    raise RuntimeError("Archive request failed")
            elif task == "dictionary":
                with store.connection() as db:
                    before = db.execute("select max(fetched) from wiki_dictionary").fetchone()[0]
                wiki_metadata.run("dictionary")
                with store.connection() as db:
                    after = db.execute("select max(fetched) from wiki_dictionary").fetchone()[0]
                if before != after:
                    store.index_profiles(rebuild=True)
            else:
                wiki_metadata.run("hourly")
                store.index_profiles()
            with store.connection(True) as db:
                db.execute("update sources set period=?,success=?,failed=0 where source=?",
                           (today,store.utcnow().isoformat(),task))
        except Exception as exc:
            store.failed(task)
            logging.warning("Discovery task %s failed: %s", task, type(exc).__name__)
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
