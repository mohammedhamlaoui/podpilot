"""Read-only infrastructure and Paddle signals for Owner Admin HQ."""
from __future__ import annotations

import os
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx

from app.core import config
from app.services import r2_service, supabase_service


def _unavailable(reason: str) -> dict:
    return {"status": "unavailable", "reason": reason}


def storage_status() -> dict:
    """Do not equate a missing mount, ledger, or configured cap with zero."""
    oracle = _unavailable("Oracle monitoring mount is unavailable")
    mount = "/srv/admin-oracle-monitor"
    try:
        if os.path.ismount(mount):
            stats = os.statvfs(mount)
            oracle = {
                "status": "available", "total_bytes": stats.f_blocks * stats.f_frsize,
                "free_bytes": stats.f_bavail * stats.f_frsize,
                "used_bytes": (stats.f_blocks - stats.f_bfree) * stats.f_frsize,
                "source": "oracle_filesystem",
            }
    except OSError:
        pass

    ledger: dict[str, dict] = {}
    try:
        rows = supabase_service.admin_client().table("storage_provider_usage").select(
            "provider,baseline_bytes,committed_bytes,pending_bytes,observed_at"
        ).execute().data or []
        for row in rows:
            if row.get("provider") in {"oracle", "r2"} and row.get("observed_at"):
                ledger[row["provider"]] = {
                    "status": "available", "baseline_bytes": row["baseline_bytes"],
                    "committed_bytes": row["committed_bytes"],
                    "pending_bytes": row["pending_bytes"],
                    "observed_at": row["observed_at"],
                    "source": "storage_provider_usage",
                }
    except Exception:
        pass

    r2 = _unavailable("R2 inventory is unavailable")
    try:
        total = count = 0
        paginator = r2_service._client.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=config.R2_BUCKET_NAME, PaginationConfig={"PageSize": 1000, "MaxItems": 100000}):
            for obj in page.get("Contents", []):
                count += 1
                total += int(obj["Size"])
            if count >= 100000:
                raise ValueError("R2 inventory exceeds monitoring limit")
        r2 = {"status": "available", "used_bytes": total, "object_count": count, "source": "r2_object_inventory"}
    except Exception:
        pass

    # The cap is policy, not R2's physical capacity. Never invent a default.
    cap = os.getenv("R2_STORAGE_LIMIT_BYTES", "")
    if cap.isdecimal():
        r2["configured_cap_bytes"] = int(cap)
    else:
        r2["configured_cap_status"] = "unavailable"

    cdn = _unavailable("CDN Worker delivery has not been verified")
    try:
        base = os.getenv("CDN_BASE_URL", "https://cdn.podpilot.space")
        parsed = urlparse(base)
        if parsed.scheme == "https" and parsed.hostname == "cdn.podpilot.space":
            response = httpx.get(base + "/health", timeout=5, follow_redirects=False)
            cdn = {"status": "reachable" if response.status_code == 404 else "available" if response.status_code == 200 else "unavailable",
                   "http_status": response.status_code, "delivery_status": "unverified" if response.status_code != 200 else "health_endpoint_ok"}
    except Exception:
        pass
    return {"oracle": oracle, "r2": r2, "reservations": {
        "oracle": ledger.get("oracle", _unavailable("Oracle reservation ledger is unavailable")),
        "r2": ledger.get("r2", _unavailable("R2 reservation ledger is unavailable")),
    }, "cdn": cdn}


def paddle_live_summary() -> dict:
    """Bounded live read; financial values are only reported for one currency."""
    if config.PADDLE_ENVIRONMENT != "production" or not config.PADDLE_API_KEY:
        return _unavailable("Paddle LIVE API is not configured")
    try:
        transactions = _paddle_transactions()
    except (httpx.HTTPError, ValueError, KeyError):
        return _unavailable("Paddle LIVE transactions could not be read")
    completed = [row for row in transactions if row.get("status") == "completed"]
    currencies = {row.get("currency_code") for row in completed}
    gross = None
    if not currencies or currencies == {"USD"}:
        try:
            gross = sum(int(row["details"]["totals"]["grand_total"]) for row in completed)
        except (KeyError, TypeError, ValueError):
            pass
    return {"status": "available", "environment": "production", "transaction_count": len(transactions),
            "completed_count": len(completed), "gross_usd_minor": gross,
            "gross_status": "available" if gross is not None else "unavailable",
            "refund_status": "unavailable", "refund_reason": "Paddle adjustments read permission is unavailable",
            "source": "paddle_live_transactions", "refreshed_at": datetime.now(timezone.utc).isoformat()}


def _paddle_transactions() -> list[dict]:
    url = "https://api.paddle.com/transactions?per_page=100"
    headers = {"Authorization": f"Bearer {config.PADDLE_API_KEY}"}
    transactions: list[dict] = []
    with httpx.Client(timeout=12) as client:
        for _ in range(10):
            response = client.get(url, headers=headers)
            response.raise_for_status()
            payload = response.json()
            transactions.extend(payload.get("data") or [])
            pagination = (payload.get("meta") or {}).get("pagination") or {}
            if not pagination.get("has_more"):
                return transactions
            url = pagination.get("next")
            parsed = urlparse(url or "")
            if parsed.scheme != "https" or parsed.hostname != "api.paddle.com" or parsed.port is not None or parsed.path != "/transactions":
                raise ValueError("Invalid Paddle pagination URL")
    raise ValueError("Paddle transaction history exceeds monitoring limit")


def paddle_live_transactions(page: int, page_size: int) -> dict:
    if config.PADDLE_ENVIRONMENT != "production" or not config.PADDLE_API_KEY:
        return {"status": "unavailable", "reason": "Paddle LIVE API is not configured", "items": []}
    try:
        rows = _paddle_transactions()
    except (httpx.HTTPError, ValueError, KeyError):
        return {"status": "unavailable", "reason": "Paddle LIVE transactions could not be read", "items": []}
    items = []
    for row in rows[(page - 1) * page_size:page * page_size]:
        totals = ((row.get("details") or {}).get("totals") or {})
        items.append({
            "paddle_transaction_id": row.get("id"), "paddle_customer_id": row.get("customer_id"),
            "paddle_subscription_id": row.get("subscription_id"), "status": row.get("status"),
            "currency_code": row.get("currency_code"), "gross_amount_minor": totals.get("grand_total"),
            "occurred_at": row.get("billed_at") or row.get("created_at"),
        })
    return {"status": "available", "source": "paddle_live_transactions", "items": items,
            "page": page, "page_size": page_size, "total": len(rows),
            "pages": max(1, (len(rows) + page_size - 1) // page_size)}
