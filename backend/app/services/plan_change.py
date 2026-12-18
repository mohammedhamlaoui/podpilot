"""Preview and confirm a change to an existing Paddle subscription."""
from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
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


def _first_purchase(user_id, custom):
    from app.api.recovery import sql
    intent = custom.get("checkout_intent_id")
    if custom.get("intro_offer"):
        rows = sql("SELECT txn FROM intro_checkouts WHERE user_id=? AND version=? AND intent=?",
                   user_id, custom["intro_offer"], intent)
        if not rows:
            raise _conflict()
        return rows[0]["txn"]
    if intent:
        rows = sql("SELECT transaction_id FROM campaigns WHERE user_id=? AND intent=?", user_id, intent)
        if rows:
            return rows[0]["transaction_id"]


def _date(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _intro_due(client, current, user_id):
    custom = current.get("custom_data") or {}
    period = current["current_billing_period"]
    start, end = _date(period["starts_at"]), _date(period["ends_at"])
    if current.get("started_at") and (_date(current["started_at"]) - start).total_seconds() < -86400:
        return None
    txn = _first_purchase(user_id, custom)
    if not txn:
        return None
    original = _request(client, "GET", "/transactions/" + txn)
    if (original["subscription_id"] != current["id"] or original["customer_id"] != current["customer_id"]
            or original["status"] != "completed" or not original.get("discount_id")
            or original["currency_code"] != "USD"):
        raise _conflict()
    billed = original.get("billing_period") or original["details"]["line_items"][0]["billing_period"]
    if _date(billed["ends_at"]) != end:
        return None
    if original["items"][0]["price"]["id"] != current["items"][0]["price"]["id"]:
        raise _conflict()
    totals = original["details"]["totals"]
    paid = int(totals["subtotal"]) - int(totals["discount"])
    if int(totals["subtotal"]) != 899 or not 0 < paid < 899:
        raise _conflict()
    paired = (original.get("custom_data") or {}).get("intro_both_cents")
    # Older launch checkouts predate the paired-price snapshot.
    if not paired and paid == 499:
        paired = 599
    if not paired:
        paired = (paid * 1099 + 449) // 899
    delta = int(paired) - paid
    now = datetime.now(timezone.utc)
    if not 0 <= delta <= 200 or not start <= now < end or (end-start).days > 31:
        raise _conflict()
    fraction = Decimal(str((end-now).total_seconds())) / Decimal(str((end-start).total_seconds()))
    return int((fraction * delta).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


_discount_lock = threading.Lock()


def _upgrade_discount(client, target, cents):
    # Reuse private non-recurring discounts by amount, never expose a checkout code.
    with _discount_lock, closing(sqlite3.connect(QUOTE_DB)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS upgrade_discounts (price TEXT, cents INTEGER, id TEXT, PRIMARY KEY(price,cents))")
        saved = db.execute("SELECT id FROM upgrade_discounts WHERE price=? AND cents=?", (target, cents)).fetchone()
        if saved:
            return saved[0]
        data = _request(client, "POST", "/discounts", json={
            "description": "PodPilot first month upgrade", "type": "flat", "mode": "custom",
            "currency_code": "USD", "amount": str(cents), "restrict_to": [target],
            "recur": False, "enabled_for_checkout": False})
        if data.get("recur") is not False or data.get("enabled_for_checkout") is not False:
            raise _conflict()
        db.execute("INSERT INTO upgrade_discounts VALUES (?,?,?)", (target, cents, data["id"]))
        return data["id"]


def _discounted_quote(client, path, body, target, quote, due):
    difference = quote["due"] - due
    for attempt in range(2):
        if difference <= 0:
            break
        body["discount"] = {"id": _upgrade_discount(client, target, difference), "effective_from": "immediately"}
        revised = _quote(_request(client, "PATCH", path + "/preview", json=body))
        if any(revised[k] != quote[k] for k in ("next", "recurring", "renews")):
            raise _conflict()
        applied = quote["due"] - revised["due"]
        if attempt == 0 and 0 < applied < difference and revised["due"] > due:
            # If the discount itself was prorated, re-preview the adjusted amount.
            adjusted = round(difference * difference / applied)
            if difference < adjusted <= 1099:
                difference = adjusted
                continue
        quote = revised
        break
    if quote["due"] > due or quote["credit"] or quote["next"] != quote["recurring"]:
        raise HTTPException(409, "We couldn't verify your first-month price. Your plan has not changed.")
    return {**quote, "intro": True}


def change(client, row, user_id, target, confirmation=None, *, solo_upgrade=False, display_only=False):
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
        try:
            due = _intro_due(client, current, user_id) if solo_upgrade else None
        except (TypeError, KeyError, ValueError, IndexError, sqlite3.Error) as exc:
            raise HTTPException(503, "Unable to verify your original plan price.") from exc
        if display_only:
            if due is not None and quote["due"] > due:
                # Don't advertise a discount the billing integration can't create.
                caller = _request(client, "GET", "/").get("caller") or {}
                if "discount.write" not in (caller.get("permissions") or []):
                    return {"available": False}
            return {"due": min(quote["due"], due) if due is not None else quote["due"],
                    "estimated": due is not None, "renews": quote["renews"]}
        if due is not None:
            quote = _discounted_quote(client, path, body, target, quote, due)
        snapshot = (user_id, sub, old, target, current.get("updated_at"), quote, body)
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
