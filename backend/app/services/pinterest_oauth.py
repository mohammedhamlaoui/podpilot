"""Server-only Pinterest credentials. Provision through SSH, never through the dashboard."""
import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import closing, contextmanager
from pathlib import Path
from urllib.parse import urlencode

import httpx

CALLBACK = "https://api.podpilot.space/api/pinterest/callback"
ROOT = Path(os.getenv("PINTEREST_PRIVATE_DIR", "/var/lib/podpilot-pinterest"))
DB = ROOT / "oauth.sqlite3"


@contextmanager
def locked():
    ROOT.mkdir(mode=0o700, exist_ok=True)
    with closing(sqlite3.connect(DB, timeout=25)) as db, db:
        db.execute("create table if not exists vault(k text primary key, v text)")
        db.execute("begin immediate")
        yield db


def put(db, key, value):
    db.execute("insert or replace into vault values(?,?)", (key, json.dumps(value)))


def get(db, key):
    row = db.execute("select v from vault where k=?", (key,)).fetchone()
    return json.loads(row[0]) if row else {}


def configured():
    if not DB.exists():
        return False
    with locked() as db:
        return bool(get(db, "active"))


def begin(client_id, secret):
    if not client_id.isdigit() or not 16 <= len(secret) <= 256 or not secret.isalnum():
        raise ValueError("Invalid app credentials")
    state = secrets.token_urlsafe(32)
    with locked() as db:
        put(db, "pending", dict(client_id=client_id, secret=secret,
            digest=hashlib.sha256(state.encode()).hexdigest(), deadline=time.time()+600))
    return "https://www.pinterest.com/oauth/?" + urlencode(dict(client_id=client_id,
        redirect_uri=CALLBACK, response_type="code", scope="user_accounts:read", state=state))


def exchange(db, config, payload):
    response = httpx.post("https://api.pinterest.com/v5/oauth/token",
        auth=(config["client_id"], config["secret"]), data=payload, timeout=15)
    response.raise_for_status()
    data = response.json()
    access = data["access_token"]
    refresh = data.get("refresh_token") or config.get("refresh")
    ttl = int(data["expires_in"])
    if ttl < 60:
        raise ValueError("Invalid lifetime")
    if not all(isinstance(t, str) and t and t.isascii() and t.isprintable()
               for t in (access, refresh)):
        raise ValueError("Invalid OAuth response")
    put(db, "active", dict(client_id=config["client_id"], secret=config["secret"],
        access=access, refresh=refresh, expires=time.time()+ttl))
    return access


def complete(state, code):
    if not DB.exists() or not code or len(code)>2048 or len(state)>128:
        return False
    with locked() as db:
        cfg = get(db, "pending")
        if cfg.get("deadline", 0) <= time.time() or not secrets.compare_digest(
                cfg["digest"], hashlib.sha256(state.encode()).hexdigest()):
            return False
        db.execute("delete from vault where k='pending'")
        exchange(db, cfg, dict(grant_type="authorization_code", code=code, redirect_uri=CALLBACK))
    return True


def access(rejected=None):
    if not DB.exists():
        return None
    with locked() as db:
        cfg = get(db, "active")
        if not cfg:
            return None
        if cfg["expires"] > time.time()+86400 and cfg["access"] != rejected:
            return cfg["access"]
        return exchange(db, cfg, dict(grant_type="refresh_token", refresh_token=cfg["refresh"]))
