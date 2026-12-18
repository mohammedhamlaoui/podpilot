"""Immutable branded paths for active affiliates."""
import os, re, sqlite3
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
        rows = affiliate_service._client().table("affiliate_accounts").select(
            "status,referral_code").eq("id", row[1]).limit(1).execute().data
        if rows and rows[0]["status"] == "active":
            code = affiliate_service.normalize_referral_code(rows[0].get("referral_code"))
            if code:
                return f"https://podpilot.space{row[0]}?ref={code}"
    raise HTTPException(404, "Partner link unavailable.")
