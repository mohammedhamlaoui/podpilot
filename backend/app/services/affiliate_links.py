"""Immutable branded paths for active affiliates."""
import hashlib, os, re, sqlite3, secrets
from contextlib import closing
from pathlib import Path
from typing import Literal
from fastapi import HTTPException
from app.services import affiliate_service

Destination = Literal["/", "/pricing", "/redbubble-upload-automation", "/teepublic-upload-automation"]


def slug_key(value: str) -> str:
    slug = value.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,38}[a-z0-9]", slug):
        raise HTTPException(422, "Use 3 to 40 letters, numbers or internal hyphens.")
    return slug


DB = Path(os.getenv("RECOVERY_DB", "/var/lib/podpilot-recovery/campaigns.sqlite3")).with_name("partner-links.sqlite3")


def migrate():
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS affiliate_links (
            slug TEXT PRIMARY KEY, affiliate_id TEXT NOT NULL, destination TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)""")
        db.execute("CREATE INDEX IF NOT EXISTS partner_slugs ON affiliate_links(affiliate_id,created_at)")


        db.executescript("""
            CREATE TABLE IF NOT EXISTS owner_promos(code TEXT PRIMARY KEY, percent INTEGER NOT NULL CHECK(percent BETWEEN 1 AND 99), active INTEGER NOT NULL DEFAULT 1);
            CREATE TABLE IF NOT EXISTS external_partners(code TEXT PRIMARY KEY, label TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS partner_visits(code TEXT, visitor TEXT, clicks INTEGER DEFAULT 1,
                PRIMARY KEY(code,visitor));
            CREATE TABLE IF NOT EXISTS partner_signups(user_id TEXT PRIMARY KEY, code TEXT NOT NULL);
        """)


def create_external(label, name, destination):
    label = label.strip()
    if not label:
        raise HTTPException(422, "Enter a partner name.")
    slug = slug_key(name)
    code = "EXTL" + secrets.token_hex(10).upper()
    try:
        with closing(sqlite3.connect(DB)) as db, db:
            db.execute("INSERT INTO external_partners VALUES (?,?)", (code, label))
            db.execute("INSERT INTO affiliate_links(slug,affiliate_id,destination) VALUES(?,?,?)",
                       (slug, code, destination))
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "This name is taken. Choose another.") from exc
    return {"slug": slug}


def external(code):
    if not re.fullmatch("EXTL[A-F0-9]{20}", code):
        return False
    with closing(sqlite3.connect(DB)) as db:
        return bool(db.execute("SELECT 1 FROM external_partners WHERE code=?", (code,)).fetchone())


def visit(code, visitor):
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("""INSERT INTO partner_visits(code,visitor) VALUES(?,?)
                      ON CONFLICT(code,visitor) DO UPDATE SET clicks=clicks+1""",
                   (code, hashlib.sha256((code + visitor).encode()).hexdigest()))


def attach(code, user_id, first_visit):
    created = affiliate_service._client().auth.admin.get_user_by_id(user_id).user.created_at
    if created < first_visit or affiliate_service.get_attached_referral(user_id):
        return {"attributed": False}
    with closing(sqlite3.connect(DB)) as db, db:
        saved = db.execute("INSERT OR IGNORE INTO partner_signups VALUES(?,?)", (user_id, code))
        return {"attributed": bool(saved.rowcount)}


def external_report():
    with closing(sqlite3.connect(DB)) as db:
        db.row_factory = sqlite3.Row
        rows = [dict(r) for r in db.execute("""
            SELECT p.code,p.label,l.slug,l.destination,count(v.visitor) AS visitors,
                   coalesce(sum(v.clicks),0) AS clicks
            FROM external_partners p JOIN affiliate_links l ON l.affiliate_id=p.code
            LEFT JOIN partner_visits v ON v.code=p.code
            GROUP BY p.code ORDER BY l.created_at DESC""")]
        users = dict(db.execute("SELECT user_id,code FROM partner_signups"))
    from collections import Counter
    signups = Counter(users.values())
    paid = set()
    ids = list(users)
    for i in range(0,len(ids),50):
        offset = 0
        while True:
            batch = (affiliate_service._client().table("billing_transactions").select("customer_user_id")
                     .in_("customer_user_id", ids[i:i+50]).eq("status", "completed")
                     .not_.is_("paddle_subscription_id", "null").gt("gross_amount_minor", 0)
                     .order("paddle_transaction_id").range(offset, offset+499).execute().data)
            paid.update(r["customer_user_id"] for r in batch)
            if len(batch) < 500:
                break
            offset += len(batch)
    buyers = Counter(users[uid] for uid in paid)
    for row in rows:
        code = row.pop("code")
        row.update(signups=signups[code], buyers=buyers[code])
    return rows


def list_links(partner: str):
    with closing(sqlite3.connect(DB)) as db:
        db.row_factory = sqlite3.Row
        return [dict(row) for row in db.execute(
            "SELECT slug,destination FROM affiliate_links WHERE affiliate_id=? ORDER BY created_at DESC", (partner,))]


def create(partner: str, name: str, destination: Destination):
    slug = slug_key(name)
    db = affiliate_service._client()
    if not db.table("affiliate_accounts").select("id").eq("id", partner).eq("status", "active").execute().data:
        raise HTTPException(409, "Choose an active affiliate.")
    row = dict(slug=slug, affiliate_id=partner, destination=destination)
    try:
        with closing(sqlite3.connect(DB)) as conn, conn:
            conn.execute("INSERT INTO affiliate_links(slug,affiliate_id,destination) VALUES(?,?,?)",
                         (slug, partner, destination))
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "This name is taken. Choose another.") from exc
    return row


def resolve(name: str):
    from typing import get_args
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute("SELECT destination,affiliate_id FROM affiliate_links WHERE slug=?", (slug_key(name),)).fetchone()
    if row and row[0] in get_args(Destination):
        if external(row[1]):
            return f"https://podpilot.space{row[0]}?ref={row[1]}"
        rows = affiliate_service._client().table("affiliate_accounts").select(
            "status,referral_code").eq("id", row[1]).limit(1).execute().data
        if rows and rows[0]["status"] == "active":
            code = affiliate_service.normalize_referral_code(rows[0].get("referral_code"))
            if code:
                return f"https://podpilot.space{row[0]}?ref={code}"
    raise HTTPException(404, "Partner link unavailable.")

def promo_sql(statement, *values):
    with closing(sqlite3.connect(DB)) as db, db:
        db.row_factory = sqlite3.Row
        return [dict(row) for row in db.execute(statement, values)]


def add_promo(code, percent):
    from app.core import config
    if not re.fullmatch("[A-Z0-9][A-Z0-9_-]{2,31}", code) or code == (config.PADDLE_COMBINED_PROMO_CODE or "").upper():
        raise HTTPException(422, "Choose another code using 3 to 32 letters, numbers, underscores or hyphens.")
    try:
        promo_sql("INSERT INTO owner_promos(code,percent) VALUES(?,?)", code, percent)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "Code already exists.") from exc
    return {"code":code}


def referral_label(code):
    if external(code):
        return promo_sql("SELECT label FROM external_partners WHERE code=?",code)[0]["label"]
    account = affiliate_service._client().table("affiliate_accounts").select("id").eq("referral_code",code).eq("status","active").limit(1).execute().data
    if not account:
        raise HTTPException(404, "Partner unavailable.")
    rows = promo_sql("SELECT slug FROM affiliate_links WHERE affiliate_id=? ORDER BY created_at LIMIT 1", account[0]["id"])
    return rows[0]["slug"] if rows else code
