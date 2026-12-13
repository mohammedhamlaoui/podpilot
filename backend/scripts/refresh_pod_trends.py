"""One shared UTC snapshot per day. Run from backend with python -m scripts.refresh_pod_trends."""
import httpx
from app.services.pod_trends import fetch, FeedError
from app.services.supabase_service import admin_client


def refresh(db, client):
    if not db.rpc("claim_pod_refresh", {}).execute().data:
        print("Already attempted today. No RSS request needed.")
        return 0
    try:
        entries = fetch(client)
        saved = db.rpc("save_pod_snapshot", {"entries": entries}).execute().data
    except Exception as error:
        db.table("pod_trend_sources").update({"failed": True}).eq("id", "google").execute()
        if isinstance(error, FeedError):
            print("RSS refresh failed. Previous snapshot retained.")
            return 1
        raise
    print(f"Stored {saved} US searches. POD matches: {sum(bool(e['category']) for e in entries)}.")
    return 0


if __name__ == "__main__":
    with httpx.Client() as session:
        raise SystemExit(refresh(admin_client(), session))
