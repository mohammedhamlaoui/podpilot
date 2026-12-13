import os
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("R2_ENDPOINT", "https://example.r2.cloudflarestorage.com")
for key in ("SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
            "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
    os.environ.setdefault(key, "test-" + key.lower())

from urllib.parse import parse_qs, urlsplit
from types import SimpleNamespace
import httpx
from fastapi import HTTPException, Response

from app.services import pinterest_oauth as oauth
from app.api import pinterest_callback, pod_trends
from app.api.admin import auth


def test_rotation_and_consent(tmp_path, monkeypatch):
    monkeypatch.setattr(oauth, "ROOT", tmp_path)
    monkeypatch.setattr(oauth, "DB", tmp_path / "test.db")
    now = [100000]
    monkeypatch.setattr(oauth, "time", SimpleNamespace(time=lambda: now[0]))
    calls = []

    def post(url, auth, data, timeout):
        assert auth == ("1", "x"*40)
        calls.append(data)
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "access_token": "a"+str(len(calls)), "refresh_token": "r"+str(len(calls)), "expires_in": 172800})

    monkeypatch.setattr(httpx, "post", post)
    monkeypatch.setattr(pinterest_callback.pinterest_trends, "refresh", lambda: None)
    def start():
        return parse_qs(urlsplit(oauth.begin("1", "x"*40)).query)["state"][0]
    state = start()
    assert not oauth.complete("wrong", "code")
    now[0] += 601
    assert not oauth.complete(state, "code")
    state = start()
    assert pinterest_callback.callback("code", state).status_code == 200
    assert not oauth.complete(state, "code")
    assert oauth.access() == "a1"
    now[0] += 87000
    assert oauth.access() == "a2"
    assert calls[-1]["refresh_token"] == "r1"
    assert oauth.access(rejected="a2") == "a3"
    assert calls[-1]["refresh_token"] == "r2"
    assert oauth.access(rejected="a2") == "a3"


def test_preview_is_private(monkeypatch):
    monkeypatch.delenv("PINTEREST_PUBLIC_APPROVED", raising=False)
    monkeypatch.setattr(pod_trends.pinterest_trends, "cached", lambda preview: {"items": ["test"]})
    def require(uid):
        if uid != "owner":
            raise HTTPException(403)
    monkeypatch.setattr(auth, "_active_principal", require)
    assert not pod_trends.pinterest(Response(), SimpleNamespace(id="guest"))["items"]
    assert pod_trends.pinterest(Response(), SimpleNamespace(id="owner"))["preview"]
