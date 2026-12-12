import asyncio
from typing import Literal
from app.services import doctor_history as store
import hmac
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import Field, ValidationError

from app.api.routes import (
    _refund_ai_token, _require_marketplace_access, _reserve_ai_token,
)
from app.core.auth import AuthUser, get_current_user
from app.core.config import SUPABASE_SERVICE_ROLE_KEY
from app.services import ai_security as security
from app.services.listing_doctor import Listing, Report, StrictModel, analyze, configured
from app.services.supabase_service import admin_client

router = APIRouter(prefix="/api/listing-doctor")


class ReviewInput(Listing):
    design_id: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_-]{1,128}$")


class Snapshot(StrictModel):
    listing: Listing
    report: Report


async def parse_body(request, model, maximum):
    if request.headers.get("content-type", "").split(";")[0] != "application/json":
        raise HTTPException(415, "Send JSON.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > maximum:
            raise HTTPException(413, "Please shorten your listing.")
        body.extend(chunk)
    try:
        return model.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, "Check your title, description and comma-separated tags.") from None


def guest_key(request):
    # Use the ASGI peer, with proxy forwarding restricted to trusted peers at deployment.
    peer = request.client.host if request.client else "unknown"
    day = datetime.now(timezone.utc).date()
    return hmac.digest(SUPABASE_SERVICE_ROLE_KEY.encode(), f"doctor:{day}:{peer}".encode(), "sha256").hex()


def reserve_guest(key):
    try:
        allowed = admin_client().rpc("ai_guest_attempt", {
            "client_key": key, "ip_cap": security.setting("GUEST_DAILY", 2),
            "total_cap": security.setting("GUEST_GLOBAL_DAILY", 100),
        }).execute().data
    except Exception:
        raise HTTPException(503, "Free checks are temporarily unavailable.") from None
    if allowed is not True:
        security.event("guest_daily_limit", key)
        raise HTTPException(429, "Free check limit reached. Try tomorrow or sign in to use plan credits.")


@router.post("/analyze")
async def review(request: Request):
    key = guest_key(request)
    payload = await parse_body(request, ReviewInput, 32768)
    design_id = getattr(payload, "design_id", None)
    listing = Listing.model_validate(payload.model_dump(exclude={"design_id"}))
    image = revision = None
    user = None
    if "authorization" in request.headers:
        user = await get_current_user(request, request.headers["authorization"])
        await run_in_threadpool(_require_marketplace_access, user.id, listing.marketplace)
    else:
        if design_id:
            raise HTTPException(401, "Sign in to check a saved design.")
        await security.verify_guest(request)

    if not configured():
        raise HTTPException(503, "AI reviews are not configured right now. Please try again later.")

    async with security.generation(request, user.id if user else None, payload.model_dump()):
        if design_id:
            from app.services.doctor_image import prepare
            image, revision = await prepare(user.id, design_id, listing.marketplace)
        if user:
            reservation = await run_in_threadpool(_reserve_ai_token, user.id)
        else:
            await run_in_threadpool(reserve_guest, key)
        try:
            result = await security.bounded(analyze(listing, image) if image else analyze(listing))
        except (Exception, asyncio.CancelledError) as error:
            if user:
                await run_in_threadpool(_refund_ai_token, user.id, reservation, reason="listing_doctor")
            if isinstance(error, asyncio.CancelledError):
                raise
            raise HTTPException(503, "AI review unavailable. Your listing is still here. Try again later.") from None


    if user and store.enabled:
        try:
            row = history_row(user.id, listing, result)
            row.update(design_id=design_id, image_revision=revision)
            saved_id = await run_in_threadpool(store.insert, row)
            return {**result, "history_id": str(saved_id)}
        except HTTPException:
            # A completed analysis remains usable even if persistence fails.
            return {**result, "history_id": None}
    return result


def history_table():
    return admin_client().table("listing_analyses")


def execute(query):
    try:
        return query.execute().data
    except Exception:
        raise HTTPException(503, "Listing history unavailable. Please try again later.") from None


def history_row(owner, listing, result):
    return {
        "user_id": owner, "marketplace": listing.marketplace,
        "original_title": listing.title, "original_description": listing.description,
        "original_tags": listing.tags, "overall_score": result["overall_score"],
        "analysis_result": result,
    }


@router.post("/history")
async def save(request: Request, user: AuthUser = Depends(get_current_user)):
    subject = security.opaque(user.id)
    await security.gate([security.rule("history_save", subject, security.setting("SAVE_RPM", 10))], subject)
    snapshot = await parse_body(request, Snapshot, 65536)
    row = history_row(user.id, snapshot.listing, snapshot.report.result())
    if store.enabled:
        return {"id": await run_in_threadpool(store.insert, row)}
    rows = await run_in_threadpool(execute, history_table().insert(row))
    return {"id": rows[0]["id"]}


@router.get("/history")
def history(offset: int = Query(0, ge=0), q: str = Query("", max_length=180),
            marketplace: Literal["redbubble", "teepublic"] | None = None,
            user: AuthUser = Depends(get_current_user)):
    if store.enabled:
        return store.page(user.id, offset, q, marketplace)
    query = history_table()
    return execute(query.select("id,original_title,marketplace,overall_score,created_at")
                   .eq("user_id", user.id).order("created_at", desc=True).order("id", desc=True)
                   .range(offset, offset + 9))


@router.get("/history/scores")
def scores(user: AuthUser = Depends(get_current_user)):
    return store.latest(user.id) if store.enabled else []


@router.get("/history/{item_id}")
def open_report(item_id: UUID, user: AuthUser = Depends(get_current_user)):
    if store.enabled:
        return store.detail(user.id, item_id)
    rows = execute(history_table().select("*").eq("user_id", user.id).eq("id", str(item_id)))
    if not rows:
        raise HTTPException(404, "Analysis not found.")
    return rows[0]


@router.delete("/history/{item_id}")
def remove(item_id: UUID, user: AuthUser = Depends(get_current_user)):
    def delete_original():
        execute(history_table().delete().eq("user_id", user.id).eq("id", str(item_id)))
    if store.enabled:
        store.remove(user.id, item_id, delete_original)
    else:
        delete_original()
    return {"ok": True}
