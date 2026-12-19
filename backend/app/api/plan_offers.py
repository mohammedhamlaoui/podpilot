"""Owner-managed public offers. All prices are USD cents before tax."""
from datetime import datetime, timedelta
from typing import Literal
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from app.api import billing
from app.api.admin.auth import require_owner
from app.api.recovery import first_month, now, sql, admin_client
from app.core import config

router = APIRouter()
BASE = {"redbubble": 899, "teepublic": 899, "all_platforms": 1099}
ANNUAL = "annual"


class Edit(BaseModel):
    action: Literal["save", "start", "pause", "resume"]
    version: str
    days: int = Field(ge=1, le=365)
    cents: int | None = Field(default=None, ge=1)


def state(key):
    if key not in (*BASE, ANNUAL):
        raise HTTPException(404, "Unknown plan.")
    rows = sql("SELECT * FROM public_offers WHERE plan=?", key)
    if rows:
        result = rows[0]
    else:
        start = None
        if key == ANNUAL and config.PADDLE_COMBINED_PROMO_STARTS_AT:
            try:
                start = datetime.fromisoformat(config.PADDLE_COMBINED_PROMO_STARTS_AT.replace("Z","+00:00"))
                if not start.tzinfo:
                    start = None
            except ValueError:
                pass
        result = dict(plan=key,version="initial",days=7,cents=None,enabled=bool(start),
                      starts_at=start.isoformat() if start else None,
                      ends_at=(start+timedelta(days=7)).isoformat() if start else None)
    result["base"] = BASE.get(key)
    result["enabled"] = bool(result["enabled"])
    result["active"] = bool(result["enabled"] and result["starts_at"] and
                            datetime.fromisoformat(result["starts_at"]) <= now() < datetime.fromisoformat(result["ends_at"]))
    return result


def annual_window():
    row = state(ANNUAL)
    if row["active"]:
        return datetime.fromisoformat(row["starts_at"]), datetime.fromisoformat(row["ends_at"])


def request_paddle(method, path, **kwargs):
    key = billing._normalize_paddle_api_key(config.PADDLE_API_KEY)
    try:
        result = httpx.request(method, billing._paddle_api_base()+path, timeout=12,
                               headers={"Authorization":"Bearer "+key}, **kwargs)
        if result.status_code == 400 and result.json().get("error", {}).get("code") == "transaction_balance_less_than_charge_limit":
            raise HTTPException(422, "This offer brings the total below Paddle's minimum payment. Try another code or plan.")
        result.raise_for_status()
        return result.json()["data"]
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(502, "Paddle could not confirm this offer. Check the price and try again.") from None


def payload(plan, cents, price):
    return {"currency_code":"USD", "items":[{"price_id":price,"quantity":1}],
            "discount":{"type":"flat","amount":str(BASE[plan]-cents),
                        "description":"First month offer","recur":False}}


def check_amount(data, cents):
    totals = data["details"]["totals"]
    if totals["currency_code"] != "USD" or int(totals["grand_total"]) != cents:
        raise HTTPException(422, "Paddle returned a different total. Offer unavailable.")


def verify(plan, cents):
    if plan == ANNUAL:
        body = {"items":[{"price_id":config.PADDLE_COMBINED_PROMO_PRICE_ID,"quantity":1}],
                "discount_id":config.PADDLE_COMBINED_PROMO_DISCOUNT_ID}
        cents = 10990
    else:
        if not cents or cents >= BASE[plan]:
            raise HTTPException(422, "Enter a positive price below the monthly rate.")
        price = billing._resolve_subscription_price_id(plan=plan, cycle="monthly")
        billing._verify_relaunch_subscription_price(price,plan,"monthly")
        body = payload(plan,cents,price)
    check_amount(request_paddle("POST","/transactions/preview",json=body), cents)


@router.get("/api/admin/plan-offers")
def plans(_=Depends(require_owner)):
    return [state(key) for key in (ANNUAL,*BASE)]


@router.post("/api/admin/plan-offers/{plan}")
def edit(plan: str, data: Edit, owner=Depends(require_owner)):
    row = state(plan)
    if data.version != row["version"]:
        raise HTTPException(409, "Offer changed. Reload the page.")
    stamp = now()
    if data.action in ("start","save"):
        row["days"] = data.days
        row["cents"] = None if plan == ANNUAL else data.cents
        if data.action == "save" and row["active"]:
            raise HTTPException(409, "Pause the offer or restart its countdown.")
        row["enabled"] = data.action == "start"
        row["starts_at"] = stamp.isoformat() if row["enabled"] else None
        row["ends_at"] = (stamp+timedelta(days=data.days)).isoformat() if row["enabled"] else None
    elif data.action == "resume":
        if not row["ends_at"] or datetime.fromisoformat(row["ends_at"]) <= stamp:
            raise HTTPException(422, "Start a new countdown for this offer.")
        row["enabled"] = True
    else:
        row["enabled"] = False
    if data.action != "pause":
        verify(plan,row["cents"])
    saved = sql("""INSERT INTO public_offers(plan,version,days,cents,enabled,starts_at,ends_at,actor)
                   VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(plan) DO UPDATE SET
                   version=excluded.version,days=excluded.days,cents=excluded.cents,enabled=excluded.enabled,
                   starts_at=excluded.starts_at,ends_at=excluded.ends_at,actor=excluded.actor
                   WHERE public_offers.version=? RETURNING plan""",
                plan,str(uuid4()),row["days"],row["cents"],row["enabled"],row["starts_at"],row["ends_at"],
                str(owner.user_id),data.version)
    if not saved:
        raise HTTPException(409,"Offer changed. Reload the page.")
    return state(plan)


@router.get("/api/billing/intro-offers")
def public_offers(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {key:{k:row[k] for k in ("cents","version","ends_at")}
            for key in BASE if (row:=state(key))["active"]}


def validate(plan, version, user):
    row = state(plan)
    if not row["active"] or version != row["version"]:
        raise HTTPException(410,"This offer changed or ended. Return to Pricing for current offers.")
    account = admin_client().auth.admin.get_user_by_id(user.id).user
    if not user.email or not account.email_confirmed_at or account.email != user.email or not first_month(str(user.id)):
        raise HTTPException(403,"This offer requires a verified account with no prior subscription.")
    return row


def checkout(plan, version, user, intent, price):
    row = validate(plan,version,user)
    uid = str(user.id)
    previous = sql("SELECT txn, intent FROM intro_checkouts WHERE user_id=? AND version=?",uid,version)
    if previous:
        return previous[0]["txn"],row["cents"],previous[0]["intent"]
    customers = request_paddle("GET","/customers",params={"email":user.email})
    customer = next((c for c in customers if c["email"].lower()==user.email.lower()),None)
    if not customer:
        customer = request_paddle("POST","/customers",json={"email":user.email})
    if request_paddle("GET","/subscriptions",params={"customer_id":customer["id"]}):
        raise HTTPException(403,"This offer is only available before your first subscription.")
    body = payload(plan,row["cents"],price)
    both = state("all_platforms")
    paired = both["cents"] if both["active"] else None
    body.update(customer_id=customer["id"],custom_data={"user_id":uid,"plan_key":plan,
                "billing_cycle":"monthly","checkout_intent_id":intent["id"],"intro_offer":version,
                "intro_both_cents":paired})
    txn = request_paddle("POST","/transactions",json=body)
    check_amount(txn,row["cents"])
    if not txn.get("discount_id") or txn.get("customer_id") != customer["id"]:
        raise HTTPException(502,"Paddle could not confirm this discount.")
    sql("INSERT OR IGNORE INTO intro_checkouts(user_id,version,txn,intent) VALUES(?,?,?,?)",uid,version,txn["id"],intent["id"])
    winner = sql("SELECT txn, intent FROM intro_checkouts WHERE user_id=? AND version=?",uid,version)[0]
    return winner["txn"],row["cents"],winner["intent"]


def code_checkout(user, plan, cycle, price, intent, percent, code, partner=None):
    base = BASE[plan] * (10 if cycle == "annual" else 1)
    due = (base * (100 - percent) + 49) // 100
    if due < 70:
        raise HTTPException(422, f"{percent}% off leaves ${due/100:.2f} before tax. Paddle requires at least $0.70. Try another code or select annual billing.")
    account = admin_client().auth.admin.get_user_by_id(user.id).user
    if not user.email or not account.email_confirmed_at or account.email != user.email:
        raise HTTPException(403, "Confirm your email before using this code.")
    customers = request_paddle("GET", "/customers", params={"email": user.email})
    customer = next((c for c in customers if c["email"].lower() == user.email.lower()), None)
    if not customer:
        customer = request_paddle("POST", "/customers", json={"email": user.email})
    if request_paddle("GET", "/subscriptions", params={"customer_id":customer["id"]}):
        raise HTTPException(403, "Codes apply to your first subscription payment only.")
    txn = request_paddle("POST", "/transactions", json={
        "customer_id":customer["id"], "currency_code":"USD", "items":[{"price_id":price,"quantity":1}],
        "discount":{"type":"percentage","amount":str(percent),"description":"First payment offer","recur":False},
        "custom_data":{"user_id":str(user.id),"checkout_intent_id":intent["id"],
                       "plan_key":plan,"billing_cycle":cycle,"owner_promo":code}})
    totals = txn["details"]["totals"]
    if (not txn.get("discount_id") or txn["customer_id"] != customer["id"] or totals["currency_code"] != "USD"
            or abs(int(totals["discount"])*100 - int(totals["subtotal"])*percent) > 50):
        raise HTTPException(502, "Could not verify the discounted amount.")
    from app.services.affiliate_links import promo_sql
    promo_sql("INSERT INTO promo_orders(txn,user_id,promo,partner,percent) VALUES(?,?,?,?,?)",
              txn["id"],str(user.id),code,partner,percent)
    return txn["id"], {k:int(totals[k]) for k in ("subtotal","discount","tax","grand_total")}
