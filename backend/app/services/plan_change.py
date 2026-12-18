"""Preview and confirm a change to an existing Paddle subscription."""
import re
import secrets
import threading
import time

import httpx
from fastapi import HTTPException

# The API runs one worker. A restart invalidates outstanding previews.
_pending = {}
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
        with _lock:
            now = time.monotonic()
            for key, (expires, _) in list(_pending.items()):
                if expires <= now:
                    del _pending[key]
            if confirmation is None:
                token = secrets.token_urlsafe(32)
                _pending[sub] = (now + 180, (token, snapshot))
                return {**quote, "token": token}
            saved = _pending.get(sub)
            if not saved or saved[1] != (confirmation, snapshot):
                raise _conflict()
            del _pending[sub]
        result = _request(client, "PATCH", path, json=body)
        _check(result, row, target)
        return {"updated": True}
    finally:
        with _lock:
            _busy.discard(sub)
