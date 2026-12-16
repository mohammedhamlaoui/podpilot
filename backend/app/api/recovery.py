"""Opt-in checkout follow-up. One sequence and one reward transaction per account."""
import os, json, sqlite3
from contextlib import closing
from pathlib import Path
from datetime import datetime, timezone, timedelta
from html import escape
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field, model_validator

from app.api.admin.auth import require_owner
from app.core import config
from app.core.auth import get_current_user
from app.services.supabase_service import admin_client

router = APIRouter()
PLANS = {"teepublic": "TeePublic", "redbubble": "Redbubble", "all_platforms": "All Platforms"}


class Letter(BaseModel):
    minutes: int = Field(ge=15, le=43200)
    percent: int = Field(ge=0, le=99)
    subject: str = Field(min_length=1, max_length=120, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=1500)
    button: str = Field(min_length=1, max_length=48)


class Campaign(BaseModel):
    enabled: bool = False
    address: str = Field(default="", max_length=220)
    letters: list[Letter] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def ordered(self):
        for a, b in zip(self.letters, self.letters[1:]):
            if a.minutes >= b.minutes or a.percent > b.percent:
                raise ValueError("Increase times and keep discounts level or increasing.")
        return self


DEFAULT = Campaign(letters=[
    Letter(minutes=60, percent=0, subject="Pick up where you left off",
           body="Your {plan} checkout is still here. Ready to get your next design listed?", button="Resume checkout"),
    Letter(minutes=1440, percent=50, subject="A little gift for your first month 🎁",
           body="Save {discount} on your first month of {plan}. Sign in with this email to use your reward.", button="Claim my reward"),
    Letter(minutes=2880, percent=75, subject="Your {plan} reward just got bigger",
           body="Here’s {discount} off your first month. Spend less time on uploads and more time creating.", button="Get my discount")
])


def sql(statement, *params):
    path = os.getenv("RECOVERY_DB", "/var/lib/podpilot-recovery/campaigns.sqlite3")
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.row_factory = sqlite3.Row
        return [dict(row) for row in db.execute(statement, params)]


def migrate():
    path = os.getenv("RECOVERY_DB", "/var/lib/podpilot-recovery/campaigns.sqlite3")
    with closing(sqlite3.connect(path)) as db:
        db.executescript(Path(__file__).with_name("recovery.sql").read_text())


def first(query):
    return next(iter(query.limit(1).execute().data), None)


def settings():
    rows = sql("SELECT settings FROM recovery_settings WHERE id=1")
    return Campaign.model_validate_json(rows[0]["settings"]) if rows else DEFAULT


def ready():
    return all(os.getenv(k) for k in ("RESEND_API_KEY", "RECOVERY_FROM", "RECOVERY_API_URL"))


@router.get("/api/admin/recovery")
def read(_=Depends(require_owner)):
    return {"campaign": settings(), "ready": ready()}


@router.post("/api/admin/recovery")
def save(data: Campaign, _=Depends(require_owner)):
    if data.enabled and not data.address.strip():
        raise HTTPException(409, "Add a business mailing address before enabling.")
    if data.enabled and not ready():
        raise HTTPException(409, "Configure Resend and sender details before enabling.")
    sql("INSERT OR REPLACE INTO recovery_settings VALUES (1, ?)", data.model_dump_json())
    return {"saved": True}


def eligible(uid, intent):
    db = admin_client()
    q = db.table("paddle_checkout_intents")
    row = first(q.select("*").eq("id", intent).eq("user_id", uid))
    if not row or row["intent_type"] != "subscription" or row["billing_interval"] != "monthly" or row["status"] != "opened" or row["plan_key"] not in PLANS:
        return None
    if first(db.table("paddle_checkout_intents").select("id").eq("user_id", uid).eq("intent_type", "subscription").eq("status", "paid")):
        return None
    sub = first(db.table("subscriptions").select("*").eq("user_id", uid))
    if sub and (sub.get("paddle_subscription_id") or sub.get("status") in ("active", "trialing", "past_due")):
        return None
    return row


@router.get("/api/recovery/available")
def available(user=Depends(get_current_user)):
    return {"available": bool(ready() and settings().enabled and not sql(
        "SELECT 1 FROM campaigns WHERE user_id=?", str(user.id)))}


@router.post("/api/recovery/join/{intent}")
def join(intent: UUID, user=Depends(get_current_user)):
    uid = str(user.id)
    row = eligible(uid, str(intent))
    if not row or not user.email or not settings().enabled or datetime.fromisoformat(row["created_at"]) < now()-timedelta(hours=1):
        raise HTTPException(409, "Checkout follow-up unavailable.")
    stamp = now().isoformat()
    data = sql("""INSERT OR IGNORE INTO campaigns(user_id,intent,email,consent_at,next_at,unsubscribe_id)
                  VALUES(?,?,?,?,?,?) RETURNING user_id""", uid, str(intent), user.email, stamp, stamp, str(uuid4()))
    if not data:
        raise HTTPException(409, "Email preferences already recorded.")
    return {"joined": True}


@router.get("/api/recovery/stop/{key}", response_class=HTMLResponse)
def confirm_stop(key: UUID):
    return '<form method="post"><button>Unsubscribe from PodPilot checkout emails</button></form>'


@router.post("/api/recovery/stop/{key}", response_class=HTMLResponse)
def stop(key: UUID):
    sql("UPDATE campaigns SET stopped=1,pending=NULL WHERE unsubscribe_id=?", str(key))
    return "You’re unsubscribed from PodPilot checkout emails."


def now():
    return datetime.now(timezone.utc)


def redeem(user, token, plan, price):
    from app.api.billing import _paddle_api_base, _normalize_paddle_api_key
    denied = HTTPException(403, "Open your latest reward email and sign in with the original account.")
    try:
        token = str(UUID(token))
    except ValueError:
        raise denied
    uid = str(user.id)
    rows = sql("SELECT * FROM campaigns WHERE user_id=? AND reward=?", uid, token)
    row = rows[0] if rows else None
    if not row or row["email"] != user.email or not row["percent"]:
        raise denied
    intent = eligible(uid, row["intent"])
    if not intent or intent["plan_key"] != plan or intent["selected_price_id"] != price:
        raise denied
    account = admin_client().auth.admin.get_user_by_id(uid).user
    if not account.email_confirmed_at or account.email != row["email"]:
        raise denied
    txn = row["transaction_id"]
    if not txn:
        key = _normalize_paddle_api_key(config.PADDLE_API_KEY)
        try:
            with httpx.Client(base_url=_paddle_api_base(), headers={"Authorization": "Bearer "+key}, timeout=15) as paddle:
                customers = paddle.get("/customers", params={"email": user.email}).raise_for_status().json()["data"]
                customer = next((c for c in customers if c["email"].lower() == user.email.lower()), None)
                if not customer:
                    customer = paddle.post("/customers", json={"email": user.email}).raise_for_status().json()["data"]
                cid = customer["id"]
                if paddle.get("/subscriptions", params={"customer_id": cid}).raise_for_status().json()["data"]:
                    raise denied
                # Only one request may issue a transaction, even across API replicas.
                locked = sql("UPDATE campaigns SET claimed=1 WHERE user_id=? AND reward=? AND claimed=0 RETURNING user_id", uid, token)
                if not locked:
                    raise HTTPException(425, "Reward is being prepared. Refresh shortly.")
                payload = {
                    "customer_id": cid, "items": [{"price_id": price, "quantity": 1}],
                    "discount": {"type": "percentage", "amount": str(row["percent"]),
                                 "description": "First month reward", "recur": False},
                    "custom_data": {"user_id": uid, "checkout_intent_id": row["intent"],
                                    "plan_key": plan, "billing_cycle": "monthly", "email": user.email}
                }
                response = paddle.post("/transactions", json=payload)
                if 400 <= response.status_code < 500:
                    sql("UPDATE campaigns SET claimed=0 WHERE user_id=? AND reward=?", uid, token)
                txn = response.raise_for_status().json()["data"]["id"]
                sql("UPDATE campaigns SET transaction_id=? WHERE user_id=? AND reward=?", txn, uid, token)
        except httpx.HTTPError:
            raise HTTPException(503, "Reward checkout unavailable. Please contact support.") from None
    return {"selected_price_id": price, "checkout_intent_id": row["intent"],
            "transaction_id": txn, "reward_percent": row["percent"]}


def render(letter, plan, link, unsubscribe, address=""):
    def fill(value):
        return value.replace("{plan}", PLANS[plan]).replace("{discount}", f"{letter.percent}%")
    offer = f"{letter.percent}% off your first month" if letter.percent else "Your checkout is saved"
    terms = "Then renews monthly at the regular price. For this account only." if letter.percent else ""
    address = address or "podpilot.space"
    logo = config.PUBLIC_APP_URL + "/brand/podpilot-logo-full.png"
    html = f"""<div style="background:#f5f4ff;padding:24px 10px;font:16px/1.6 Arial;color:#252147">
    <div style="max-width:480px;margin:auto;background:white;border-radius:22px;padding:30px">
    <img alt="PodPilot" width="136" src="{escape(logo)}">
    <div style="margin:24px 0;background:#fff2dc;border-radius:18px;text-align:center;padding:20px;font-size:24px">
    {'🎁' if letter.percent else '✨'}<br><b>{offer}</b></div>
    <p>{escape(fill(letter.body)).replace(chr(10), '<br>')}</p>
    <a style="display:inline-block;background:#5741cc;color:white;text-decoration:none;padding:13px 23px;border-radius:30px" href="{escape(link)}"><b>{escape(fill(letter.button))} →</b></a>
    <p style="font-size:13px">{terms}</p><small>PodPilot · {escape(address)}<br>
    You requested checkout updates. <a href="{escape(unsubscribe)}">Unsubscribe</a></small></div></div>"""
    return dict(subject=fill(letter.subject), html=html,
                text="\n\n".join([offer, fill(letter.body), fill(letter.button)+" "+link, terms, address, "Unsubscribe "+unsubscribe]))


@router.post("/api/admin/recovery/preview")
def preview(letter: Letter, _=Depends(require_owner)):
    return render(letter, "teepublic", "#", "#", settings().address)


def deliver(row, campaign):
    uid, index = row["user_id"], row["step"]
    def update(values):
        columns = ", ".join(f"{key}=?" for key in values)
        sql(f"UPDATE campaigns SET {columns} WHERE user_id=? AND step=? AND stopped=0 AND claimed=0",
            *values.values(), uid, index)

    start = datetime.fromisoformat(row["consent_at"])
    if index >= len(campaign.letters) or now()-start > timedelta(days=31):
        return update({"next_at": None})
    letter = campaign.letters[index]
    due = start + timedelta(minutes=letter.minutes)
    if not row["pending"] and due > now():
        # Re-read timing edits within an hour even if a later step was scheduled.
        return update({"next_at": min(due, now()+timedelta(hours=1)).isoformat()})
    intent = eligible(uid, row["intent"])
    user = admin_client().auth.admin.get_user_by_id(uid).user
    if not intent or not user or not user.email_confirmed_at or user.email != row["email"]:
        return update({"stopped": True})
    pending = json.loads(row["pending"]) if row["pending"] else None
    if not pending:
        token = str(uuid4()) if letter.percent else None
        link = f"{config.PUBLIC_APP_URL}/checkout?plan={intent['plan_key']}&billing=monthly"
        if token:
            link += "#reward=" + token
        unsubscribe = os.environ["RECOVERY_API_URL"].rstrip("/") + "/api/recovery/stop/" + row["unsubscribe_id"]
        payload = render(letter, intent["plan_key"], link, unsubscribe, campaign.address)
        payload.update({"from": os.environ["RECOVERY_FROM"], "to": [row["email"]],
                        "headers": {"List-Unsubscribe": "<"+unsubscribe+">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}})
        pending = {"payload": payload, "since": now().isoformat()}
        if not sql("""UPDATE campaigns SET pending=?, reward=?, percent=? WHERE user_id=? AND step=?
                       AND pending IS NULL AND claimed=0 AND stopped=0 RETURNING user_id""",
                   json.dumps(pending), token, letter.percent, uid, index):
            return
    if now()-datetime.fromisoformat(pending["since"]) > timedelta(hours=23):
        return update({"next_at": None})
    if not sql("SELECT 1 FROM campaigns WHERE user_id=? AND stopped=0 AND claimed=0 AND step=?",uid,index):
        return
    response = httpx.post("https://api.resend.com/emails", json=pending["payload"], timeout=15,
                          headers={"Authorization": "Bearer "+os.environ["RESEND_API_KEY"],
                                   "Idempotency-Key": f"recovery/{row['intent']}/{index}"})
    response.raise_for_status()
    return update({"step": index+1, "pending": None, "next_at": (now()+timedelta(minutes=15)).isoformat()})


def run():
    campaign = settings()
    if not campaign.enabled or not ready():
        return
    rows = sql("""SELECT * FROM campaigns WHERE stopped=0 AND claimed=0 AND next_at<=?
                  ORDER BY next_at LIMIT 100""", now().isoformat())
    for row in rows:
        try:
            deliver(row, campaign)
        except Exception as exc:
            print("Recovery delivery failed:", type(exc).__name__, flush=True)
            sql("UPDATE campaigns SET next_at=? WHERE user_id=? AND step=?",
                (now()+timedelta(minutes=10)).isoformat(), row["user_id"], row["step"])
