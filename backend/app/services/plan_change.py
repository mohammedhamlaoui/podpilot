"""Preview and confirm a change to an existing Paddle subscription."""
from contextlib import closing
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import secrets
import threading
import time

import httpx
from fastapi import HTTPException

logger = logging.getLogger(__name__)
QUOTE_DB = Path(os.getenv("RECOVERY_DB", "/var/lib/podpilot-recovery/campaigns.sqlite3")).with_name("plan-quotes.sqlite3")
_lock = threading.Lock()
_busy = set()


def _conflict():
    return HTTPException(409, "Your plan or price changed. Review a new quote before confirming.")


def _request(client, method, path, **kwargs):
    try:
        response = client.request(method, path, **kwargs)
        if response.status_code == 403:
            raise HTTPException(503, "Plan changes are currently unavailable.")
        if response.status_code in (400, 402, 409, 422):
            raise HTTPException(409, "Paddle declined this change. Check your payment method and subscription in Billing.")
        response.raise_for_status()
        return response.json()["data"]
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(502, "Could not verify the change. Check Billing before trying again.") from exc


def _check(current, row, price):
    items = current.get("items") or []
    if (current.get("id") != row["paddle_subscription_id"] or
            not row.get("paddle_customer_id") or current.get("customer_id") != row["paddle_customer_id"] or
            current.get("status") != "active" or current.get("scheduled_change") or
            current.get("collection_mode") != "automatic" or current.get("currency_code") != "USD" or
            len(items) != 1 or items[0].get("quantity") != 1 or
            items[0].get("price", {}).get("id") != price):
        raise HTTPException(409, "This subscription cannot be switched right now. Check its status in Billing.")


def _quote(data):
    try:
        now = data["immediate_transaction"]["details"]["totals"]
        renewal = data["next_transaction"]
        upcoming = renewal["details"]["totals"]
        regular = data["recurring_transaction_details"]["totals"]
        if any(t["currency_code"] != "USD" for t in (now, upcoming, regular)):
            raise ValueError()
        amounts = dict(due=int(now["grand_total"]), credit=int(now.get("credit_to_balance") or 0),
                       next=int(upcoming["grand_total"]), recurring=int(regular["grand_total"]))
        if min(amounts.values()) < 0:
            raise ValueError()
        return {**amounts, "renews": renewal["billing_period"]["starts_at"][:10]}
    except (TypeError, ValueError, KeyError) as exc:
        raise HTTPException(502, "Paddle did not return a complete price preview.") from exc


def _store_or_consume(sub, snapshot, confirmation):
    # Store only a digest. An atomic delete makes confirmation single-use across restarts.
    token = secrets.token_urlsafe(32) if confirmation is None else confirmation
    digest = hashlib.sha256(json.dumps([token, snapshot], sort_keys=True).encode()).hexdigest()
    try:
        with closing(sqlite3.connect(QUOTE_DB, timeout=3)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS quotes (sub TEXT PRIMARY KEY, digest TEXT, expires REAL)")
            db.execute("DELETE FROM quotes WHERE expires <= ?", (time.time(),))
            if confirmation is None:
                db.execute("INSERT OR REPLACE INTO quotes VALUES (?, ?, ?)", (sub, digest, time.time() + 180))
                return token
            if db.execute("DELETE FROM quotes WHERE sub=? AND digest=?", (sub, digest)).rowcount != 1:
                raise _conflict()
    except sqlite3.Error as exc:
        logger.exception("Plan quote storage unavailable")
        raise HTTPException(503, "Unable to verify your quote. Please try again later.") from exc


def _sync_verified(current):
    # Use the same ownership and event ordering rules as subscription webhooks.
    from app.api.paddle_webhook import _handle_subscription_event
    _handle_subscription_event("subscription.updated", current,
                               event_id="reconcile_" + secrets.token_hex(16),
                               occurred_at=current["updated_at"])


def _recover(client, path, row, target):
    # The write may have succeeded. Never repeat it on an ambiguous response.
    for delay in (0, 1, 2):
        if delay:
            time.sleep(delay)
        try:
            current = _request(client, "GET", path, timeout=3)
            _check(current, row, target)
        except HTTPException:
            continue
        try:
            _sync_verified(current)
        except Exception:
            logger.exception("Plan sync failed after provider confirmation, awaiting webhook")
        return {"updated": True}
    raise HTTPException(502, "Change not verified. Check Billing before trying again.")


def change(client, row, user_id, target, confirmation=None):
    sub = row.get("paddle_subscription_id") or ""
    old = row.get("paddle_price_id")
    if not re.fullmatch(r"sub_[a-z0-9]{26}", sub) or not old or old == target or row.get("status") != "active":
        raise _conflict()
    with _lock:
        if sub in _busy:
            raise _conflict()
        _busy.add(sub)
    try:
        path = "/subscriptions/" + sub
        current = _request(client, "GET", path)
        _check(current, row, old)
        body = {"items": [{"price_id": target, "quantity": 1}],
                "proration_billing_mode": "prorated_immediately", "on_payment_failure": "prevent_change"}
        preview = _request(client, "PATCH", path + "/preview", json=body)
        quote = _quote(preview)
        snapshot = (user_id, sub, old, target, current.get("updated_at"), quote)
        token = _store_or_consume(sub, snapshot, confirmation)
        if confirmation is None:
            return {**quote, "token": token}
        try:
            result = _request(client, "PATCH", path, json=body)
        except HTTPException as exc:
            if exc.status_code != 502:
                raise
            return _recover(client, path, row, target)
        _check(result, row, target)
        return {"updated": True}
    finally:
        with _lock:
            _busy.discard(sub)
