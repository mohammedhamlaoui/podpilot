from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from app.core.auth import get_current_user
from app.services.pod_trends import RULES, SOURCE, URL
from app.services.rate_limiter import RateLimit, enforce_user_limit
from app.services.supabase_service import admin_client


def access(user=Depends(get_current_user)):
    enforce_user_limit(user.id, RateLimit("pod_trends", 60))


router = APIRouter(prefix="/api/trends", dependencies=[Depends(access)])


def present(data):
    last = data["last_success"]
    data["stale"] = bool(last and datetime.fromisoformat(last) < datetime.now(timezone.utc) - timedelta(days=1))
    data["state"] = "error" if data.pop("failed") else "ready"
    data["source_name"] = SOURCE
    for item in data["items"]:
        item.update(item["history"][0])
        item.update(source_name=SOURCE, source_url=data["source_url"], country=data["country"],
                    status="New" if item["appearances"] == 1 else "Recurring")
    return data


def read(days, category=None, trend_id=None):
    try:
        return present(admin_client().rpc("read_pod_snapshot", {
            "span_days": days, "selected_category": category or None,
            "selected_id": str(trend_id) if trend_id else None,
        }).execute().data)
    except Exception:
        raise HTTPException(503, "Trend cache unavailable.") from None


def period(days: int = Query(1)):
    if days not in (1, 7, 30, 90):
        raise HTTPException(422, "Unsupported period.")
    return days


@router.get("")
def trends(days: int = Depends(period), category: str = "", country: str = "US", source: str = "google"):
    if country != "US" or source != "google" or category and category not in RULES:
        raise HTTPException(422, "Unsupported filter.")
    return read(days, category)


@router.get("/categories")
def categories():
    return list(RULES)


@router.get("/sources")
def sources():
    return [dict(id="google", name=SOURCE, country="US", source_url=URL)]


@router.get("/{trend_id}")
def detail(trend_id: UUID, days: int = Query(90)):
    if days not in (1, 7, 30, 90):
        raise HTTPException(422, "Unsupported period.")
    items = read(days, trend_id=trend_id)["items"]
    if not items:
        raise HTTPException(404, "Trend unavailable.")
    return items[0]
