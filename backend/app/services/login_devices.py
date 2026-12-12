"""Login presence is independent of upload locks and subscription access."""
import hashlib
import ipaddress
import mmap
import os
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException
from app.services import doctor_history

ENABLED = os.getenv("LOGIN_DEVICES_ENABLED") == "1"


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def browser_info(agent):
    browser = next((name for token, name in (
        ("Edg", "Edge"), ("OPR/", "Opera"), ("SamsungBrowser/", "Samsung Internet"),
        ("Firefox/", "Firefox"), ("FxiOS/", "Firefox"), ("Chrome/", "Chrome"),
        ("CriOS/", "Chrome"), ("Safari/", "Safari")
    ) if token in agent), "Unknown browser")
    os_name = next((name for token, name in (
        ("iPhone", "iOS"), ("iPad", "iPadOS"), ("Android", "Android"), ("Windows", "Windows"),
        ("CrOS", "ChromeOS"), ("Macintosh", "macOS"), ("Linux", "Linux")
    ) if token in agent), "Unknown OS")
    return browser, os_name


@lru_cache(maxsize=2)
def _index(version):
    path = Path(os.getenv("DEVICE_GEO_DIR", "/srv/device-geo")) / f"country{version}.bin"
    with path.open("rb") as f:
        return mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)


def country(value):
    try:
        addr = ipaddress.ip_address(value)
        if not addr.is_global:
            return None
        index = _index(addr.version)
        size = len(addr.packed)
        step = 2 * size + 2
        lo, hi = 0, len(index) // step
        while lo < hi:
            mid = (lo + hi) // 2
            start = mid * step
            if addr.packed < index[start:start+size]:
                hi = mid
            elif addr.packed > index[start+size:start+2*size]:
                lo = mid + 1
            else:
                return index[start+2*size:start+step].decode("ascii")
    except (ValueError, OSError):
        return None


def check(user_id, sid):
    if not sid:
        raise HTTPException(401, "Please sign in again.")
    with doctor_history.session(user_id) as db:
        blocked = db.execute("""SELECT 1 FROM public.login_devices
            WHERE user_id=%s AND session_hash=%s AND revoked_at IS NOT NULL""",
            (user_id, digest(sid))).fetchone()
    if blocked:
        raise HTTPException(401, "login_session_revoked")


def presence(user, agent, address, device, connected):
    if not ENABLED or not user.session_id:
        raise HTTPException(503, "Login device tracking unavailable.")
    browser, platform = browser_info(agent[:512])
    try:
        ip = str(ipaddress.ip_address(address))
    except ValueError:
        ip = None
    with doctor_history.session(user.id) as db:
        row = db.execute("""
            INSERT INTO public.login_devices AS d
                (user_id,session_hash,device_hash,browser,os,ip,extension_seen)
            VALUES (%s,%s,%s,%s,%s,%s,CASE WHEN %s THEN now() END)
            ON CONFLICT (user_id,session_hash) DO UPDATE SET
                browser=excluded.browser, os=excluded.os, ip=excluded.ip,
                device_hash=excluded.device_hash, last_seen=now(),
                extension_seen=CASE WHEN excluded.device_hash=d.device_hash
                    THEN coalesce(excluded.extension_seen,d.extension_seen) ELSE excluded.extension_seen END
            WHERE d.revoked_at IS NULL RETURNING id""",
            (user.id, digest(user.session_id), digest(device) if device else None,
             browser, platform, ip, connected)).fetchone()
        if not row:
            raise HTTPException(401, "login_session_revoked")
    return {"ok": True}


def records(owner, page, size):
    if not ENABLED:
        raise HTTPException(503, "Login device tracking unavailable.")
    with doctor_history.session(owner) as db:
        total = db.execute("""SELECT count(*) AS total FROM public.login_devices
            WHERE user_id=%s AND last_seen > now()-interval '90 days'""", (owner,)).fetchone()["total"]
        rows = db.execute("""SELECT id, browser, os, host(ip) AS ip, first_seen, last_seen, revoked_at,
            revoked_at IS NULL AND last_seen >= now()-interval '150 seconds' AS online,
            revoked_at IS NULL AND extension_seen >= now()-interval '150 seconds' AS connected,
            extension_seen FROM public.login_devices
            WHERE user_id=%s AND last_seen > now()-interval '90 days'
            ORDER BY last_seen DESC,id LIMIT %s OFFSET %s""", (owner,size,(page-1)*size)).fetchall()
    for row in rows:
        row["country"] = country(row["ip"])
    return {"status":"ok", "items":rows, "total":total, "page":page, "page_size":size, "pages":max(1,(total+size-1)//size)}


def annotate_uploads(owner, items):
    if not ENABLED or not items:
        return
    from app.services import supabase_service
    # Match the browser identifier internally. Never return it to the admin client.
    devices = supabase_service.admin_client().table("user_active_devices").select(
        "id,device_id").eq("user_id", owner).in_("id", [r["id"] for r in items]).execute().data
    hashes = {str(d["id"]): digest(d["device_id"]) for d in devices if d.get("device_id")}
    with doctor_history.session(owner) as db:
        matches = db.execute("""SELECT device_hash, max(extension_seen) AS seen,
            bool_or(extension_seen >= now()-interval '150 seconds') AS connected
            FROM public.login_devices WHERE user_id=%s AND revoked_at IS NULL
            AND device_hash=ANY(%s) GROUP BY device_hash""", (owner,list(hashes.values()))).fetchall()
    lookup = {row["device_hash"]: row for row in matches}
    for item in items:
        match = lookup.get(hashes.get(str(item["id"])), {})
        item["extension_seen"] = match.get("seen")
        item["connected"] = bool(match.get("connected"))


def revoke(owner, row_id):
    if not ENABLED:
        raise HTTPException(503, "Login device tracking unavailable.")
    with doctor_history.session(owner) as db:
        row = db.execute("""UPDATE public.login_devices SET revoked_at=now()
            WHERE user_id=%s AND id=%s AND revoked_at IS NULL RETURNING id""",
            (owner, row_id)).fetchone()
        if not row:
            raise HTTPException(404, "Active login session not found.")
