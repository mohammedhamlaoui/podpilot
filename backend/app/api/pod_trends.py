import os
from fastapi import Response
from app.services import pinterest_oauth
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from app.core.auth import get_current_user
from app.services.pod_trends import SOURCE, URL
from app.services.niche_rules import CATEGORIES
from app.services.public_signals import HOLIDAYS, WIKI, NASA
from app.services.rate_limiter import RateLimit, enforce_user_limit
from app.services import trend_store, pinterest_trends

NAMES = {"google": SOURCE, "wiki": "Wikimedia Pageviews", "calendar": "Nager.Date", "nasa": "NASA / JPL"}
Provider = Literal["google", "wiki"]


def access(user=Depends(get_current_user)):
    enforce_user_limit(user.id, RateLimit("pod_trends", 60))


router = APIRouter(prefix="/api/trends", dependencies=[Depends(access)])


def present(data, provider="google"):
    last = data["last_success"]
    now = datetime.now(timezone.utc)
    age = timedelta(minutes=75) if provider == "google" else timedelta(hours=48)
    data["stale"] = bool(last and datetime.fromisoformat(last) < now - age)
    data["state"] = "error" if data.pop("failed") else "ready"
    data["source_name"] = NAMES[provider]
    data["source"] = provider
    if provider in ("calendar","nasa"):
        if provider == "nasa":
            data["country"] = None
        today = now.date().isoformat()
        data["items"] = [e for e in data.pop("events") or [] if e["date"] >= today]
        return data
    for item in data["items"]:
        item.update(item["history"][0])
        link = data["source_url"]
        if provider == "wiki":
            link += item["snapshot_day"].replace("-", "/")
        item.update(period_end=data.get("snapshot_day"),source=provider, source_name=NAMES[provider], source_url=link, country=data["country"],
                    status="New" if item["appearances"] == 1 else "Recurring")
    return data


def read(days, category=None, trend_id=None, source="google", pod=False, offset=0, theme=None):
    try:
        result = trend_store.read(source, days, category, trend_id, pod, offset, theme)
        result["source_url"] = {"google": URL, "wiki": WIKI, "calendar": HOLIDAYS, "nasa": NASA}[source]
        return present(result, source)
    except Exception:
        raise HTTPException(503, "Trend cache unavailable.") from None


@router.get("")
def trends(days: int = 0, category: str = "", country: str = "US", source: Provider = "google",
           pod: bool = True, offset: int = Query(0, ge=0, le=100000),
           theme: str = Query("",max_length=100)):
    if days not in (0, 1, 7, 30, 90) or country != "US" or category and category not in CATEGORIES:
        raise HTTPException(422, "Unsupported filter.")
    return read(days, category, source=source, pod=pod, offset=offset, theme=theme)


@router.get("/events")
def events(source: Literal["calendar","nasa"] = "calendar"):
    return read(0, source=source)


@router.get("/categories")
def categories():
    return CATEGORIES


@router.get("/sources")
def sources():
    return [dict(id=key, name=NAMES[key], country=None if key=="nasa" else "US", source_url=url)
            for key, url in (("google", URL), ("wiki", WIKI), ("calendar", HOLIDAYS), ("nasa", NASA))] + [
        dict(id="categories", name="Wikipedia categories", source_url="https://en.wikipedia.org/wiki/Help:Category"),
        dict(id="wikidata", name="Wikidata", source_url="https://www.wikidata.org/"),
    ]


@router.get("/pinterest")
def pinterest(response: Response, user=Depends(get_current_user)):
    response.headers["Cache-Control"] = "private, no-store"
    if os.getenv("PINTEREST_PUBLIC_APPROVED") == "1" and pinterest_oauth.configured():
        return pinterest_trends.cached()
    data = pinterest_trends.cached(preview=True)
    if data["items"]:
        from app.api.admin.auth import _active_principal
        try:
            _active_principal(user.id)
        except HTTPException:
            return {"state": "disabled", "items": []}
        data["preview"] = True
    return data


@router.get("/{trend_id}")
def detail(trend_id: UUID, days: int = 90, source: Provider = "google"):
    if days not in (1, 7, 30, 90):
        raise HTTPException(422, "Unsupported period.")
    items = read(days, trend_id=trend_id, source=source)["items"]
    if not items:
        raise HTTPException(404, "Trend unavailable.")
    return items[0]
