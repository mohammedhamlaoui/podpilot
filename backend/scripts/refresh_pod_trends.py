"""One shared hourly worker. Each source succeeds or fails independently."""
import httpx
from app.services import trend_store as store
from app.services.pod_trends import fetch
from app.services.public_signals import fetch_events, fetch_wiki, fetch_space


def refresh(client, provider="google"):
    if not store.claim(provider):
        print(f"{provider}: cache current or already attempted this hour.")
        return 0
    today = store.utcnow().date()
    try:
        if provider == "wiki":
            batch = fetch_wiki(client, today, store.previous(provider))
            if batch is None:
                print("wiki: next report not yet published.")
                return 0
            day, entries = batch
        elif provider == "nasa":
            day, entries = fetch_space(client, today)
        elif provider == "calendar":
            day, entries = fetch_events(client, today)
        else:
            entries = fetch(client)
            day = store.utcnow().date()
        saved = store.save(provider, day, entries)
    except Exception as error:
        store.failed(provider)
        print(f"{provider}: {type(error).__name__}. Previous snapshot retained.")
        return 1
    print(f"{provider}: stored {saved} records for {day}.")
    return 0


def main():
    store.initialize()
    failed = False
    with httpx.Client() as client:
        for provider in ("google", "wiki", "calendar", "nasa"):
            try:
                if refresh(client, provider):
                    failed = True
            except Exception as error:
                print(f"{provider}: {type(error).__name__} accessing cache.")
                failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
