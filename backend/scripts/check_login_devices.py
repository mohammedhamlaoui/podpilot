"""Run against an isolated, disposable PostgreSQL instance only."""
from types import SimpleNamespace
from uuid import uuid4
import os

from fastapi import HTTPException
from app.services import login_devices as devices

assert os.getenv("DEVICE_TEST_DB") == "isolated"
a, b = str(uuid4()), str(uuid4())
user = SimpleNamespace(id=a, session_id=str(uuid4()))
second = SimpleNamespace(id=a, session_id=str(uuid4()))
agent = "Windows NT Chrome/120.0 Edg/120.0"
devices.presence(user, agent, "8.8.8.8", "one", True)
devices.presence(user, agent, "8.8.8.8", "one", True)
assert devices.records(a, 1, 10)["total"] == 1
row = devices.records(a, 1, 10)["items"][0]
assert row["online"] and row["connected"] and row["browser"] == "Edge"
assert "session_hash" not in row and "device_hash" not in row
assert devices.records(b, 1, 10)["total"] == 0
with devices.doctor_history.session(b) as db:
    assert not db.execute("SELECT id FROM login_devices WHERE user_id=%s", (a,)).fetchall()
devices.presence(second, "Android Chrome/120", "192.168.1.1", "two", False)
assert devices.records(a, 1, 1)["pages"] == 2
assert devices.country("192.168.1.1") is None
assert devices.country("8.8.8.8") == "US"
assert devices.country("2001:4860:4860::8888")
try:
    devices.revoke(b, row["id"])
    raise AssertionError("Cross-account sign-out allowed")
except HTTPException as e:
    assert e.status_code == 404
devices.check(a, user.session_id)
devices.revoke(a, row["id"])
devices.check(a, second.session_id)
for fn in [lambda: devices.check(a, user.session_id),
           lambda: devices.presence(user, agent, "8.8.8.8", "one", False)]:
    try:
        fn()
        raise AssertionError("Revoked session accepted")
    except HTTPException as e:
        assert e.status_code == 401
with devices.doctor_history.session(a) as db:
    db.execute("UPDATE login_devices SET last_seen=now()-interval '3 minutes'")
assert all(not r["online"] for r in devices.records(a, 1, 10)["items"])
print("PASS presence, deduplication, country, offline, RLS, owner scoping, revocation and second session")
