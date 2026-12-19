"""Billing and upload access endpoints."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from pydantic import BaseModel
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response

from app.core import config
from app.core.auth import AuthUser, get_current_user
from app.services import affiliate_service, rate_limiter, subscription_service, supabase_service
from app.services.logging_utils import error_type as safe_error_type, request_id, short_id, short_user_id


def _private_billing_response(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(dependencies=[Depends(_private_billing_response)])
logger = logging.getLogger("podpilot.billing")


def _require_checkout_enabled(user_id: str) -> None:
    if not config.PADDLE_CHECKOUT_ENABLED and user_id not in config.PADDLE_CANARY_USER_IDS:
        raise HTTPException(status_code=503, detail="Purchases are temporarily unavailable while billing verification is completed.")


PADDLE_API_BASES = {
    "sandbox": "https://sandbox-api.paddle.com",
    "production": "https://api.paddle.com",
}


def _paddle_api_base() -> str:
    env = (config.PADDLE_ENVIRONMENT or "sandbox").lower()
    return PADDLE_API_BASES.get(env, PADDLE_API_BASES["sandbox"])


def _normalize_paddle_api_key(raw: str) -> str:
    """Strip whitespace, surrounding quotes, and a stray "Bearer " prefix.

    The Paddle .env value should be the raw API key only. We are defensive
    here so a copy/paste mistake doesn't break checkout.
    """
    if not raw:
        return ""
    value = str(raw).strip()
    # Strip a single matching pair of surrounding quotes.
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
        value = value[1:-1].strip()
    # Strip a stray "Bearer " prefix (case-insensitive).
    if value.lower().startswith("bearer "):
        value = value[len("Bearer "):].strip()
    return value


class UsageIncrementIn(BaseModel):
    amount: int = 1


def _extract_forwarded_ip(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    first = str(value).split(",", 1)[0].strip()
    return first or None


def _request_ip(request: Request) -> Optional[str]:
    # Prefer proxy-provided client IP headers used by common managed edges,
    # then fall back to the direct ASGI client host.
    headers = request.headers
    return (
        _extract_forwarded_ip(headers.get("cf-connecting-ip"))
        or _extract_forwarded_ip(headers.get("true-client-ip"))
        or _extract_forwarded_ip(headers.get("x-forwarded-for"))
        or (request.client.host if request.client else None)
    )


def fetch_paddle_transactions(paddle_customer_id: str) -> list[dict]:
    api_key = _normalize_paddle_api_key(config.PADDLE_API_KEY)
    if not api_key:
        return []

    url = f"{_paddle_api_base()}/transactions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Accept": "application/json",
    }
    params = {
        "customer_id": paddle_customer_id,
        "status": "completed",
    }

    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.get(url, headers=headers, params=params)

        if response.status_code >= 400:
            logger.warning(
                "[Paddle] list transactions returned status %s",
                response.status_code,
            )
            return []

        payload = response.json() or {}
        data = payload.get("data") or []

        history = []
        for txn in data:
            totals = txn.get("details", {}).get("totals", {})
            grand_total = totals.get("grand_total", "0")

            try:
                val = float(grand_total) / 100.0
            except (ValueError, TypeError):
                val = 0.0

            price_id = ""
            items = txn.get("items", [])
            if isinstance(items, list) and items:
                price_id = items[0].get("price", {}).get("id") or items[0].get("price_id") or ""

            plan_key = config.paddle_plan_for_price_id(price_id) if price_id else ""
            plan_names = {
                "redbubble": "Redbubble Plan",
                "teepublic": "TeePublic Plan",
                "all_platforms": "All Platforms Plan",
            }
            plan_name = plan_names.get(plan_key, "PodPilot Subscription")

            history.append({
                "id": txn.get("id"),
                "date": txn.get("billed_at") or txn.get("created_at"),
                "plan": plan_name,
                "value": val,
                "currency": txn.get("currency_code") or "USD",
                "status": str(txn.get("status") or "Paid").capitalize(),
                "receipt_url": txn.get("receipt_url"),
            })
        return history
    except Exception as e:
        logger.error("[Paddle] failed to list transactions error_type=%s", safe_error_type(e))
        return []


@router.get("/api/me/subscription")
def get_my_subscription(user: AuthUser = Depends(get_current_user)) -> dict:
    rate_limiter.enforce_user_limit(user.id, rate_limiter.BILLING_READ)
    access = subscription_service.get_subscription_access(user.id)
    logger.info(
        "[BillingEndpoint] request_id=%s endpoint=/api/me/subscription user_present=true user=%s degraded=%s has_active=%s",
        request_id(),
        short_user_id(user.id),
        bool(access.get("degraded")),
        bool(access.get("has_active_subscription")),
    )
    paddle_customer_id = access.get("paddle_customer_id")
    if paddle_customer_id:
        access["payment_history"] = fetch_paddle_transactions(paddle_customer_id)
    else:
        access["payment_history"] = []
    return access


@router.get("/api/me/platform-access")
def get_my_platform_access(user: AuthUser = Depends(get_current_user)) -> dict:
    rate_limiter.enforce_user_limit(user.id, rate_limiter.BILLING_READ)
    access = subscription_service.get_user_platform_access(user.id)
    logger.info(
        "[BillingEndpoint] request_id=%s endpoint=/api/me/platform-access user_present=true user=%s degraded=%s has_active=%s plan=%s status=%s current_period_ends_at=%s cancel_at_period_end=%s decision=%s",
        request_id(),
        short_user_id(user.id),
        bool(access.get("degraded")),
        bool(access.get("has_active_plan")),
        access.get("plan") or "-",
        access.get("status") or "-",
        access.get("current_period_ends_at") or "-",
        bool(access.get("cancel_at_period_end")),
        "unlocked" if access.get("has_active_plan") else "locked",
    )
    return access


@router.post("/api/billing/check-upload-access")
def check_upload_access(user: AuthUser = Depends(get_current_user)) -> dict:
    rate_limiter.enforce_user_limit(user.id, rate_limiter.BILLING_READ)
    access = subscription_service.get_subscription_access(user.id)
    logger.info(
        "[BillingEndpoint] request_id=%s endpoint=/api/billing/check-upload-access user_present=true user=%s status=%s plan=%s current_period_ends_at=%s cancel_at_period_end=%s can_upload=%s reason=%s",
        request_id(),
        short_user_id(user.id),
        access.get("status") or "-",
        access.get("plan") or "-",
        access.get("current_period_ends_at") or "-",
        bool(access.get("cancel_at_period_end")),
        bool(access.get("can_upload")),
        access.get("reason") or "-",
    )
    return access


@router.post("/api/usage/increment-upload")
def increment_upload_usage(
    payload: UsageIncrementIn,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    access = subscription_service.get_subscription_access(user.id)
    if not access.get("can_upload"):
        raise HTTPException(
            status_code=403,
            detail=subscription_service.SUBSCRIPTION_REQUIRED_DETAIL,
        )
    return subscription_service.increment_upload_usage(user.id, payload.amount)


@router.get("/api/billing/trial-eligibility")
def get_trial_eligibility(user: AuthUser = Depends(get_current_user)) -> dict:
    """Retired endpoint retained only to give old clients a clear response."""
    raise HTTPException(status_code=410, detail="Free trials are no longer offered.")


@router.post("/api/billing/start-trial")
def start_trial(user: AuthUser = Depends(get_current_user)) -> dict:
    """Retired endpoint; no new trial can be reserved."""
    raise HTTPException(status_code=410, detail="Free trials are no longer offered.")


@router.post("/api/billing/customer-portal")
async def create_customer_portal_session(
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Create a Paddle customer-portal session for the current user.

    Sessions are short-lived; we never cache the URL. PADDLE_API_KEY is read
    from backend env only — it never leaves the server.
    """
    rate_limiter.enforce_user_limit(user.id, rate_limiter.CHECKOUT)
    api_key = _normalize_paddle_api_key(config.PADDLE_API_KEY)
    if not api_key:
        logger.error("[Billing] PADDLE_API_KEY not configured")
        raise HTTPException(
            status_code=503,
            detail="Billing portal is not configured.",
        )

    subscription = subscription_service.get_user_subscription(user.id)
    paddle_customer_id: Optional[str] = (
        (subscription or {}).get("paddle_customer_id") if subscription else None
    )
    if not paddle_customer_id:
        logger.info(
            "[Billing] portal request rejected: no paddle_customer_id user=%s",
            short_user_id(user.id),
        )
        raise HTTPException(
            status_code=400,
            detail="No Paddle customer found for this account.",
        )

    paddle_subscription_id: Optional[str] = (subscription or {}).get(
        "paddle_subscription_id"
    )
    body = {}
    if paddle_subscription_id:
        body["subscription_ids"] = [paddle_subscription_id]

    url = f"{_paddle_api_base()}/customers/{paddle_customer_id}/portal-sessions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    logger.info(
        "[Paddle] creating customer portal session user=%s customer=%s subscription=%s",
        short_user_id(user.id),
        short_id(paddle_customer_id),
        short_id(paddle_subscription_id),
    )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(url, headers=headers, json=body)
    except httpx.HTTPError as error:
        logger.error("[Billing] portal request failed user=%s error_type=%s", short_user_id(user.id), safe_error_type(error))
        raise HTTPException(
            status_code=502,
            detail="Could not reach Paddle to open billing portal.",
        ) from error

    logger.info("[Paddle] portal response status=%s", response.status_code)

    if response.status_code in (401, 403):
        try:
            error_code = (response.json() or {}).get("error", {}).get("code")
        except ValueError:
            error_code = None
        logger.error(
            "[Paddle] portal error user=%s status=%s code=%s",
            short_user_id(user.id),
            response.status_code,
            error_code or "(none)",
        )
        raise HTTPException(
            status_code=502,
            detail=(
                "Paddle authentication failed. Check PADDLE_API_KEY "
                "formatting and permissions."
            ),
        )

    if response.status_code == 404:
        raise HTTPException(status_code=409, detail={
            "code": "BILLING_ACCOUNT_RECONCILIATION_REQUIRED",
            "message": "We couldn't match your existing subscription to a billing account. Contact support before starting another subscription.",
        })

    if response.status_code >= 400:
        try:
            error_code = (response.json() or {}).get("error", {}).get("code")
        except ValueError:
            error_code = None
        logger.error(
            "[Paddle] portal error user=%s status=%s code=%s",
            short_user_id(user.id),
            response.status_code,
            error_code or "(none)",
        )
        raise HTTPException(
            status_code=502,
            detail="Paddle rejected the billing portal request.",
        )

    payload = response.json() or {}
    data = payload.get("data") or {}
    urls = data.get("urls") or {}
    # Preferred path: data.urls.general.overview
    overview_url = ((urls.get("general") or {}).get("overview")) or None
    # Defensive fallbacks if Paddle ever changes the shape.
    if not overview_url:
        for key in ("overview", "manage", "subscription"):
            value = urls.get(key)
            if isinstance(value, str) and value:
                overview_url = value
                break
    if not overview_url:
        logger.error(
            "[Paddle] portal session response missing URL user=%s customer=%s",
            short_user_id(user.id),
            short_id(paddle_customer_id),
        )
        raise HTTPException(
            status_code=502,
            detail="Paddle did not return a portal URL.",
        )

    logger.info(
        "[Paddle] portal session created user=%s customer=%s",
        short_user_id(user.id),
        short_id(paddle_customer_id),
    )
    return {
        "url": overview_url,
        "expires_at": data.get("expires_at"),
    }


class CheckoutRequest(BaseModel):
    intro: Optional[str] = None
    reward: Optional[str] = None
    plan_key: Optional[str] = None
    billing_cycle: str = "monthly"
    intent_type: str = "subscription"
    credit_pack_id: Optional[str] = None
    promo_code: Optional[str] = None




def _normalize_checkout_plan(plan_key: str) -> str:
    plan = (plan_key or "").strip().lower()
    if plan == "all-platforms":
        return "all_platforms"
    return plan


def _normalize_billing_cycle(billing_cycle: str) -> str:
    return (billing_cycle or "monthly").strip().lower()


def _normalize_credit_pack_id(credit_pack_id: Optional[str]) -> str:
    value = str(credit_pack_id or "").strip().lower()
    if value.startswith("ai_credits_"):
        return "tokens_" + value.removeprefix("ai_credits_")
    return value


def _resolve_subscription_price_id(*, plan: str, cycle: str) -> str:
    price_map = {
        ("redbubble", "monthly"): config.PADDLE_REDBUBBLE_MONTHLY_PRICE_ID,
        ("redbubble", "annual"): config.PADDLE_REDBUBBLE_ANNUAL_PRICE_ID,
        ("teepublic", "monthly"): config.PADDLE_TEEPUBLIC_MONTHLY_PRICE_ID,
        ("teepublic", "annual"): config.PADDLE_TEEPUBLIC_ANNUAL_PRICE_ID,
        ("all_platforms", "monthly"): config.PADDLE_ALL_PLATFORMS_MONTHLY_PRICE_ID,
        ("all_platforms", "annual"): config.PADDLE_ALL_PLATFORMS_ANNUAL_PRICE_ID,
    }
    return (price_map.get((plan, cycle)) or "").strip()


def _subscription_price_env_name(*, plan: str, cycle: str) -> str:
    plan_prefix = {
        "redbubble": "REDBUBBLE",
        "teepublic": "TEEPUBLIC",
        "all_platforms": "ALL_PLATFORMS",
    }.get(plan, "")
    cycle_part = "ANNUAL" if cycle == "annual" else "MONTHLY"
    if not plan_prefix:
        return "UNKNOWN_PADDLE_PRICE_ID"
    return f"PADDLE_{plan_prefix}_{cycle_part}_PRICE_ID"


def _checkout_price_suffix(price_id: str) -> str:
    value = str(price_id or "").strip()
    return value[-8:] if len(value) > 8 else value or "missing"


def _verify_relaunch_subscription_price(price_id: str, plan: str, cycle: str) -> None:
    """Fail closed if a configured Paddle price differs from the published offer."""
    api_key = _normalize_paddle_api_key(config.PADDLE_API_KEY)
    if not api_key:
        raise HTTPException(status_code=503, detail="Subscription checkout is not configured.")
    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.get(
                f"{_paddle_api_base()}/prices/{price_id}",
                headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            )
        response.raise_for_status()
        price = response.json().get("data") or {}
    except (httpx.HTTPError, ValueError, TypeError) as error:
        logger.warning("[Checkout] Paddle price verification failed price=%s error=%s", _checkout_price_suffix(price_id), safe_error_type(error))
        raise HTTPException(status_code=503, detail="Subscription checkout is temporarily unavailable.") from error

    expected_amount = {
        ("redbubble", "monthly"): "899",
        ("redbubble", "annual"): "8990",
        ("teepublic", "monthly"): "899",
        ("teepublic", "annual"): "8990",
        ("all_platforms", "monthly"): "1099",
        ("all_platforms", "annual"): "10990",
    }[(plan, cycle)]
    billing_cycle = price.get("billing_cycle") or {}
    unit_price = price.get("unit_price") or {}
    valid = (
        price.get("id") == price_id
        and price.get("status") == "active"
        and unit_price.get("currency_code") == "USD"
        and str(unit_price.get("amount")) == expected_amount
        and billing_cycle.get("interval") == ("year" if cycle == "annual" else "month")
        and billing_cycle.get("frequency") == 1
        and price.get("trial_period") is None
    )
    if not valid:
        logger.error("[Checkout] Paddle price mismatches relaunch catalog price=%s plan=%s cycle=%s", _checkout_price_suffix(price_id), plan, cycle)
        raise HTTPException(status_code=503, detail="Subscription checkout is temporarily unavailable.")


def _verify_credit_pack_price(price_id: str, pack: str) -> None:
    api_key = _normalize_paddle_api_key(config.PADDLE_API_KEY)
    if not api_key:
        raise HTTPException(status_code=503, detail="Credit checkout is not configured.")
    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.get(f"{_paddle_api_base()}/prices/{price_id}",
                headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"})
        response.raise_for_status()
        price = response.json()["data"]
        valid = (price.get("id") == price_id and price.get("status") == "active"
            and price.get("billing_cycle") is None and price.get("trial_period") is None
            and price.get("unit_price", {}).get("currency_code") == "USD"
            and str(price.get("unit_price", {}).get("amount")) == {"tokens_1000": "499", "tokens_10000": "3999"}[pack])
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=503, detail="Credit checkout is temporarily unavailable.") from error
    if not valid:
        raise HTTPException(status_code=503, detail="Credit checkout is temporarily unavailable.")


def _resolve_credit_pack_price_id(credit_pack_id: str) -> str:
    pack = config.AI_TOKEN_PACKS.get(credit_pack_id)
    if not pack:
        return ""
    return (pack[1] or "").strip()


def _credit_pack_price_env_name(credit_pack_id: str) -> str:
    suffix = str(credit_pack_id or "").strip().lower().removeprefix("tokens_")
    return f"PADDLE_AI_TOKENS_{suffix}_PRICE_ID" if suffix else "PADDLE_AI_TOKENS_PRICE_ID"


def _validate_checkout_price_id(*, price_id: str, env_name: str, intent_type: str, plan: str = "", cycle: str = "") -> None:
    value = str(price_id or "").strip()
    if value.startswith("pri_"):
        return
    logger.error(
        "[Checkout] request_id=%s invalid Paddle price config intent=%s plan=%s billing=%s env_var=%s present=%s price_suffix=%s",
        request_id(),
        intent_type,
        plan or "-",
        cycle or "-",
        env_name,
        bool(value),
        _checkout_price_suffix(value),
    )
    raise HTTPException(
        status_code=500,
        detail=f"Checkout configuration error. {env_name} must be set to a valid Paddle price ID.",
    )


def _active_combined_promo():
    if not all((config.PADDLE_COMBINED_PROMO_PRICE_ID, config.PADDLE_COMBINED_PROMO_DISCOUNT_ID,
                config.PADDLE_COMBINED_PROMO_CODE)):
        return None
    from app.api.plan_offers import annual_window
    return annual_window()


@router.get("/api/billing/combined-promo")
def get_combined_promo():
    window = _active_combined_promo()
    if not window:
        return {"offer": None}
    return {"offer": {"code": config.PADDLE_COMBINED_PROMO_CODE, "ends_at": window[1].isoformat()}}


def _combined_promo_price(code: str, plan: str, cycle: str, user: AuthUser) -> str:
    price_id = config.PADDLE_COMBINED_PROMO_PRICE_ID
    if (
        plan != "all_platforms" or cycle != "annual"
        or not config.PADDLE_COMBINED_PROMO_CODE
        or not secrets.compare_digest(code.encode(), config.PADDLE_COMBINED_PROMO_CODE.encode())
        or not price_id.startswith("pri_")
        or not config.PADDLE_COMBINED_PROMO_DISCOUNT_ID.startswith("dsc_")
    ):
        raise HTTPException(status_code=400, detail="This offer is unavailable.")
    window = _active_combined_promo()
    if not window:
        raise HTTPException(status_code=400, detail="This offer is unavailable.")
    starts_at, _ = window
    account = supabase_service.admin_client().auth.admin.get_user_by_id(user.id).user
    created_at = getattr(account, "created_at", None)
    if isinstance(created_at, str):
        created_at = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    if not created_at or created_at < starts_at or any(
        item.get("paddle_subscription_id") or item.get("paddle_customer_id")
        for item in subscription_service.get_user_subscription_history(user.id)
    ):
        raise HTTPException(status_code=403, detail="This offer is for new PodPilot accounts only.")
    return price_id


def _create_combined_promo_transaction(intent: dict, user: AuthUser, price_id: str) -> str:
    if intent.get("paddle_transaction_id"):
        return intent["paddle_transaction_id"]
    base = "https://api.paddle.com" if config.PADDLE_ENVIRONMENT == "production" else "https://sandbox-api.paddle.com"
    try:
        response = httpx.post(
            f"{base}/transactions",
            headers={"Authorization": f"Bearer {_normalize_paddle_api_key(config.PADDLE_API_KEY)}"},
            json={
                "items": [{"price_id": price_id, "quantity": 1}],
                "discount_id": config.PADDLE_COMBINED_PROMO_DISCOUNT_ID,
                "collection_mode": "automatic",
                "custom_data": {"user_id": user.id, "checkout_intent_id": intent["id"],
                                "plan_key": "all_platforms", "billing_cycle": "annual"},
            },
            timeout=10,
        )
        response.raise_for_status()
        transaction = response.json()["data"]
        if transaction["discount_id"] != config.PADDLE_COMBINED_PROMO_DISCOUNT_ID:
            raise ValueError("Unexpected promotion discount")
        updated = (
            supabase_service.admin_client().table(subscription_service.CHECKOUT_INTENT_TABLE)
            .update({"paddle_transaction_id": transaction["id"]})
            .eq("id", intent["id"]).is_("paddle_transaction_id", "null").execute()
        )
        if updated.data:
            return transaction["id"]
        winner = subscription_service.get_checkout_intent(intent["id"])
        if winner and winner.get("paddle_transaction_id"):
            return winner["paddle_transaction_id"]
        raise ValueError("Missing linked promotional transaction")
    except (httpx.HTTPError, ValueError, KeyError) as error:
        logger.warning("[Checkout] promotional transaction failed error=%s", safe_error_type(error))
        raise HTTPException(status_code=503, detail="Promotional checkout is temporarily unavailable.") from error


@router.post("/api/billing/checkout")
def get_checkout_price_id(
    payload: CheckoutRequest,
    request: Request,
    user: AuthUser = Depends(get_current_user),
    x_podpilot_device_id: Optional[str] = Header(
        default=None,
        alias="X-PodPilot-Device-Id",
    ),
) -> dict:
    _require_checkout_enabled(user.id)
    rate_limiter.enforce_user_limit(user.id, rate_limiter.CHECKOUT)
    intent_type = str(payload.intent_type or "subscription").strip().lower()
    if intent_type not in {"subscription", "ai_credits"}:
        raise HTTPException(status_code=400, detail="Invalid checkout intent type.")

    plan = _normalize_checkout_plan(payload.plan_key or "")
    cycle = _normalize_billing_cycle(payload.billing_cycle)
    credit_pack_id = _normalize_credit_pack_id(payload.credit_pack_id)

    if intent_type == "ai_credits":
        if credit_pack_id not in {"tokens_1000", "tokens_10000"}:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown credit pack: '{payload.credit_pack_id}'",
            )
        resolved_id = _resolve_credit_pack_price_id(credit_pack_id)
        _validate_checkout_price_id(
            price_id=resolved_id,
            env_name=_credit_pack_price_env_name(credit_pack_id),
            intent_type="ai_credits",
            plan=credit_pack_id,
        )
        _verify_credit_pack_price(resolved_id, credit_pack_id)
        intent, reused = subscription_service.create_or_reuse_checkout_intent(
            user_id=user.id,
            intent_type="ai_credits",
            credit_pack_id=credit_pack_id,
            selected_price_id=resolved_id,
        )
        return {
            "intent_type": "ai_credits",
            "credit_pack_id": credit_pack_id,
            "trial_eligible": False,
            "eligible": False,
            "selected_price_id": resolved_id,
            "price_id": resolved_id,
            "button_label": "Buy credits",
            "trial_days": 0,
            "checkout_intent_id": intent.get("id"),
            "checkout_intent_status": intent.get("status") or "opened",
            "idempotency_key": intent.get("idempotency_key"),
            "reused_checkout_intent": reused,
        }

    if plan not in {"redbubble", "teepublic", "all_platforms"}:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown plan: '{payload.plan_key}'",
        )

    if cycle not in {"monthly", "annual"}:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid billing cycle: '{payload.billing_cycle}'",
        )

    existing = subscription_service.get_user_subscription(user.id) or {}
    if existing.get("paddle_subscription_id") and existing.get("status") in {"active", "trialing", "past_due", "paused"}:
        raise HTTPException(status_code=409, detail="Manage your existing subscription to change plans instead of starting another subscription.")

    promo_code = (payload.promo_code or "").strip()
    if payload.intro and (payload.reward or promo_code or cycle != "monthly"):
        raise HTTPException(400, "First-month offers cannot be combined.")
    if payload.reward and (promo_code or cycle != "monthly"):
        raise HTTPException(403, "Rewards apply to monthly plans only.")
    percent = None
    if promo_code and promo_code.upper() != (config.PADDLE_COMBINED_PROMO_CODE or "").upper():
        from app.services.affiliate_links import promo_sql
        from app.api.recovery import first_month
        rows = promo_sql("SELECT percent,partner FROM owner_promos WHERE code=? AND active=1", promo_code.upper())
        if not rows:
            raise HTTPException(400, "Invalid promo code. Please try again.")
        if not first_month(str(user.id)):
            raise HTTPException(403, "This offer is for new subscribers only.")
        percent = rows[0]["percent"]
    if promo_code and not percent:
        resolved_id = _combined_promo_price(promo_code, plan, cycle, user)
    else:
        resolved_id = _resolve_subscription_price_id(plan=plan, cycle=cycle)

        _validate_checkout_price_id(
            price_id=resolved_id,
            env_name=_subscription_price_env_name(plan=plan, cycle=cycle),
            intent_type="subscription",
            plan=plan,
            cycle=cycle,
        )
        _verify_relaunch_subscription_price(resolved_id, plan, cycle)
        if payload.reward:
            from app.api.recovery import redeem
            return redeem(user, payload.reward, plan, resolved_id)

    logger.info(
        "[Checkout] request_id=%s user=%s plan=%s billing=%s price_suffix=%s",
        request_id(),
        short_user_id(user.id),
        plan,
        cycle,
        _checkout_price_suffix(resolved_id),
    )

    intent, reused = subscription_service.create_or_reuse_checkout_intent(
        user_id=user.id,
        intent_type="subscription",
        plan_key=plan,
        billing_interval=cycle,
        selected_price_id=resolved_id,
        device_id=x_podpilot_device_id,
        ip_address=_request_ip(request),
        user_agent=request.headers.get("user-agent"),
    )

    attached_referral = None
    try:
        attached_referral = affiliate_service.get_attached_referral(user.id)
    except Exception as error:
        # Migration-safe rollout: affiliate metadata must never block checkout.
        logger.warning(
            "[Checkout] affiliate attribution lookup unavailable user=%s error_type=%s",
            short_user_id(user.id),
            safe_error_type(error),
        )

    transaction_id = None
    if percent:
        from app.api.plan_offers import code_checkout
        partner = rows[0]["partner"]
        transaction_id, promo_totals = code_checkout(user, plan, cycle, resolved_id, intent, percent, promo_code.upper(), partner)
    elif promo_code:
        transaction_id = _create_combined_promo_transaction(intent, user, resolved_id)
    if payload.intro:
        from app.api.plan_offers import checkout
        transaction_id, intro_cents, intro_intent = checkout(plan,payload.intro,user,intent,resolved_id)
    button_label = "Subscribe now"
    return {
        "intent_type": "subscription",
        "plan_key": plan,
        "billing_interval": cycle,
        "trial_eligible": False,
        "eligible": False,
        "trial_used": False,
        "display_cta": "subscribe",
        "selected_price_id": resolved_id,
        "price_id": resolved_id,
        "button_label": button_label,
        "trial_days": 0,
        "checkout_intent_id": intro_intent if payload.intro else intent.get("id"),
        "checkout_intent_status": intent.get("status") or "opened",
        "idempotency_key": intent.get("idempotency_key"),
        "reused_checkout_intent": reused,
        **({"reward_percent": percent, "applied_code": promo_code.upper(), "promo_totals": promo_totals} if percent else {}),
        **({"intro_cents": intro_cents} if payload.intro else {}),
        **({"transaction_id": transaction_id} if transaction_id else {}),
        "affiliate_code": (attached_referral or {}).get("referral_code"),
    }

class PlanChangeRequest(BaseModel):
    display_only: bool = False
    plan: str
    cycle: str
    token: Optional[str] = None


@router.post("/api/billing/plan-change")
def change_plan(payload: PlanChangeRequest, user: AuthUser = Depends(get_current_user)) -> dict:
    from app.services.plan_change import change

    _require_checkout_enabled(user.id)
    rate_limiter.enforce_user_limit(user.id, rate_limiter.CHECKOUT)
    target = _resolve_subscription_price_id(plan=payload.plan, cycle=payload.cycle)
    if not target:
        raise HTTPException(400, "Invalid plan or billing interval.")
    row = subscription_service.get_user_subscription(user.id) or {}
    if not row.get("paddle_subscription_id") or not row.get("paddle_customer_id"):
        raise HTTPException(409, "No linked Paddle subscription. Check your plan in Billing.")
    _verify_relaunch_subscription_price(target, payload.plan, payload.cycle)
    headers = {"Authorization": "Bearer " + _normalize_paddle_api_key(config.PADDLE_API_KEY)}
    with httpx.Client(base_url=_paddle_api_base(), headers=headers, timeout=12) as client:
        solo = row.get("paddle_price_id") in {
            config.PADDLE_REDBUBBLE_MONTHLY_PRICE_ID, config.PADDLE_TEEPUBLIC_MONTHLY_PRICE_ID}
        return change(client, row, user.id, target, payload.token,
                      solo_upgrade=solo and payload.plan == "all_platforms" and payload.cycle == "monthly",
                      display_only=payload.display_only)
