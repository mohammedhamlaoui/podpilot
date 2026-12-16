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
SUPPORT = "support@podpilot.space"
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
    Letter(minutes=60, percent=0, subject="Ready to finish your PodPilot checkout?",
           body="Queue your designs in PodPilot and let it fill in listing details as you upload.", button="Resume checkout"),
    Letter(minutes=1440, percent=50, subject="{discount} off your first month of PodPilot",
           body="Queue your designs once. PodPilot fills in titles, tags and descriptions as you upload.", button="Get {discount} off"),
    Letter(minutes=2880, percent=75, subject="Your first month of PodPilot is now {discount} off",
           body="Spend less time copying listing details. Queue your designs and let PodPilot fill in the forms.", button="Get {discount} off")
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
    return row if first_month(uid) else None


def first_month(uid):
    db = admin_client()
    if first(db.table("paddle_checkout_intents").select("id").eq("user_id", uid).eq("intent_type", "subscription").eq("status", "paid")):
        return False
    return not any(x.get("paddle_subscription_id") or x.get("status") in ("active","trialing","past_due","paused")
                   for x in db.table("subscriptions").select("status,paddle_subscription_id").eq("user_id",uid).execute().data)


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
    plan_name = PLANS[plan] if plan != "all_platforms" else "Redbubble + TeePublic"
    title = f"{letter.percent}% off your first month" if letter.percent else "Finish setting up PodPilot"
    preheader = f"Automate uploads for {plan_name}. " + ("Your discount applies at checkout. No code needed." if letter.percent else "Continue where you left off.")
    terms = "Renews monthly at the regular price after your first month." if letter.percent else ""
    hint = "Sign in with this email. No code needed." if letter.percent else "Sign in with this email to continue."
    address = address or "podpilot.space"
    logo = config.PUBLIC_APP_URL + "/brand/podpilot-logo-full.png"
    body, button = fill(letter.body), fill(letter.button)
    html = f"""<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f5f5fa">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">{escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f5f5fa"><tr><td align="center" style="padding:14px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:540px;border:1px solid #e6e5f1;border-radius:18px;font-family:'Segoe UI',Tahoma,Verdana,sans-serif;color:#191633">
<tr><td style="padding:18px 22px 14px;border-bottom:1px solid #edecf5">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img width="36" height="36" src="{escape(logo)}" alt="" style="display:block;width:36px;height:36px"></td>
<td style="padding-left:8px;font:bold 21px 'Trebuchet MS','Segoe UI',sans-serif;letter-spacing:-.7px;color:#221c3c">Pod<span style="color:#6434ce">Pilot</span></td>
</tr></table></td></tr>
<tr><td style="padding:22px 22px 18px;overflow-wrap:anywhere">
<div style="font-size:13px;font-weight:bold;color:#5830b9;line-height:20px"><span aria-hidden="true">&#10022;</span>&nbsp; {plan_name} automation</div>
<h1 style="margin:7px 0 10px;font-family:'Trebuchet MS','Segoe UI',sans-serif;font-size:30px;line-height:36px;letter-spacing:-.5px;color:#191633">{title}</h1>
<p style="margin:0 0 18px;color:#49465f;font-size:16px;line-height:24px">{escape(body).replace(chr(10), '<br>')}</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="center" bgcolor="#602cca" style="border-radius:11px">
<a href="{escape(link)}" style="display:block;padding:14px 10px;color:#ffffff;text-decoration:none;font:bold 17px/22px 'Trebuchet MS','Segoe UI',sans-serif">{escape(button)} &nbsp;&#8594;</a>
</td></tr></table>
<p style="margin:12px 0 0;text-align:center;color:#514e68;font-size:13px;line-height:19px"><span style="color:#13775b;font-weight:bold">&#10003;</span>&nbsp; {hint}</p>
</td></tr>
<tr><td style="border-top:1px solid #edecf5;padding:14px 22px 17px;color:#68667a;font-size:12px;line-height:19px">{terms+'<br>' if terms else ''}PodPilot &middot; {escape(address)}<br><a style="color:#51447a" href="mailto:{SUPPORT}">{SUPPORT}</a><br>You requested checkout updates. <a style="color:#51447a" href="{escape(unsubscribe)}">Unsubscribe</a></td></tr>
</table></td></tr></table></body></html>"""
    return dict(subject=fill(letter.subject), html=html,
                text=chr(10).join([title, plan_name+" automation", body, button+" "+link, hint, terms, address, SUPPORT, "Unsubscribe "+unsubscribe]))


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
        payload.update({"from": os.environ["RECOVERY_FROM"], "reply_to": SUPPORT, "to": [row["email"]],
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


class DirectOffer(BaseModel):
    user_id: UUID
    email: str = Field(max_length=320)
    plan: str = Field(pattern="^(redbubble|teepublic|all_platforms)$")
    percent: int = Field(ge=1, le=99)


class SendOffer(DirectOffer):
    request_id: UUID
    consent: bool


def direct_letter(data):
    return Letter(minutes=15, percent=data.percent,
                  subject="{discount} off your first month of PodPilot",
                  body="Queue your designs once. PodPilot fills in titles, tags and descriptions as you upload.",
                  button="Get {discount} off")


@router.post("/api/admin/offers/preview")
def direct_preview(data: DirectOffer, _=Depends(require_owner)):
    return render(direct_letter(data), data.plan, "#", "#", settings().address)


@router.get("/api/admin/offers")
def offer_history(_=Depends(require_owner)):
    return {"items": sql("""SELECT email, plan, percent, created_at, status
                            FROM direct_offers ORDER BY created_at DESC LIMIT 20""")}


def reserve_offer(data, actor, intent, email):
    uid, rid = str(data.user_id), str(data.request_id)
    stamp = now().isoformat()
    with closing(sqlite3.connect(os.getenv("RECOVERY_DB", "/var/lib/podpilot-recovery/campaigns.sqlite3"), timeout=10)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM direct_offers WHERE id=?", (rid,)).fetchone():
            raise HTTPException(409, "Request already processed. Check recent offers.")
        old = db.execute("SELECT * FROM campaigns WHERE user_id=?", (uid,)).fetchone()
        if old and (old["stopped"] or old["claimed"] or old["pending"] or old["email"] != email):
            raise HTTPException(409, "This account opted out, claimed a reward, changed email or has a send in progress.")
        if db.execute("""SELECT 1 FROM direct_offers WHERE user_id=? AND status IN ('accepted','sending','unknown')
                         AND created_at>?""", (uid,(now()-timedelta(minutes=1)).isoformat())).fetchone():
            raise HTTPException(409, "An offer was just requested for this account. Check recent offers.")
        unsub = old["unsubscribe_id"] if old else str(uuid4())
        token = str(uuid4())
        db.execute("""INSERT INTO direct_offers(id,user_id,email,plan,percent,created_at,actor,status)
                      VALUES(?,?,?,?,?,?,?,'sending')""", (rid,uid,email,data.plan,data.percent,stamp,actor))
        db.execute("""INSERT INTO campaigns(user_id,intent,email,consent_at,unsubscribe_id,step,reward,percent,pending)
                      VALUES(?,?,?,?,?,100,?,?,?)
                      ON CONFLICT(user_id) DO UPDATE SET intent=excluded.intent, step=100, next_at=NULL,
                      reward=excluded.reward,percent=excluded.percent,pending=excluded.pending""",
                   (uid,intent,email,stamp,unsub,token,data.percent,rid))
        return token, unsub, dict(old) if old else None


@router.post("/api/admin/offers/send")
def send_offer(data: SendOffer, owner=Depends(require_owner)):
    from app.api.billing import _resolve_subscription_price_id, _verify_relaunch_subscription_price
    from app.services import subscription_service
    cfg = settings()
    if not ready() or not cfg.address.strip():
        raise HTTPException(409, "Configure sender and mailing address first.")
    if not data.consent:
        raise HTTPException(400, "Confirm the recipient opted in.")
    uid, rid = str(data.user_id), str(data.request_id)
    user = admin_client().auth.admin.get_user_by_id(uid).user
    if not user or not user.email_confirmed_at or user.email != data.email:
        raise HTTPException(409, "Select a verified account with its current email.")
    if sql("SELECT 1 FROM campaigns WHERE user_id=? AND (stopped OR claimed OR pending IS NOT NULL)", uid):
        raise HTTPException(409, "Account unsubscribed, already claimed or has a pending send.")
    if sql("SELECT 1 FROM direct_offers WHERE id=?", rid):
        raise HTTPException(409, "Request already processed. Check recent offers.")
    if not first_month(uid):
        raise HTTPException(409, "First-month offers are for customers without a prior subscription.")
    price = _resolve_subscription_price_id(plan=data.plan, cycle="monthly")
    _verify_relaunch_subscription_price(price,data.plan,"monthly")
    intent, _ = subscription_service.create_or_reuse_checkout_intent(
        user_id=uid, intent_type="subscription", plan_key=data.plan,
        billing_interval="monthly", selected_price_id=price)
    if not eligible(uid, intent["id"]):
        raise HTTPException(409, "Checkout is no longer eligible.")
    token, unsub, old = reserve_offer(data, str(owner.user_id), intent["id"], user.email)
    stop_url = os.environ["RECOVERY_API_URL"].rstrip("/") + "/api/recovery/stop/" + unsub
    link = f"{config.PUBLIC_APP_URL}/checkout?plan={data.plan}&billing=monthly#reward={token}"
    payload = render(direct_letter(data),data.plan,link,stop_url,cfg.address)
    payload.update({"from":os.environ["RECOVERY_FROM"], "to":[user.email], "reply_to":SUPPORT,
                    "headers":{"List-Unsubscribe":"<"+stop_url+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})
    status, provider_id = "unknown", None
    try:
        if not sql("SELECT 1 FROM campaigns WHERE user_id=? AND pending=? AND stopped=0",uid,rid):
            raise HTTPException(409, "Recipient unsubscribed.")
        response = httpx.post("https://api.resend.com/emails",json=payload,timeout=15,
                              headers={"Authorization":"Bearer "+os.environ["RESEND_API_KEY"],
                                       "Idempotency-Key":"direct/"+rid})
        if response.is_success:
            provider_id = response.json().get("id")
            if provider_id:
                status = "accepted"
        elif 400 <= response.status_code < 500:
            status = "rejected"
    except (httpx.HTTPError,ValueError):
        pass
    finally:
        sql("UPDATE direct_offers SET status=?,provider_id=? WHERE id=?", status,provider_id,rid)
        if status == "rejected" and old:
            sql("""UPDATE campaigns SET pending=NULL,intent=?,step=?,next_at=?,reward=?,percent=?
                   WHERE user_id=? AND pending=? AND claimed=0 AND stopped=0""",
                old["intent"],old["step"],old["next_at"],old["reward"],old["percent"],uid,rid)
        elif status == "rejected":
            sql("DELETE FROM campaigns WHERE user_id=? AND pending=? AND claimed=0 AND stopped=0",uid,rid)
        else:
            sql("UPDATE campaigns SET pending=NULL WHERE user_id=? AND pending=?",uid,rid)
    if status != "accepted":
        raise HTTPException(502, "Resend rejected this email." if status=="rejected" else
                            "Delivery uncertain. Check Resend before sending again.")
    return {"status":status,"id":provider_id}
