"""Isolated AI boundary tests. No live identities, provider requests or database writes."""
import asyncio
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from app.api import routes, listing_doctor
from app.core.auth import AuthUser
from app.core import config
from app.services import ai_security as guard, rate_limiter, openrouter_service

SAVED = "/api/ai/listing-content"
DRAFT = SAVED + "/draft"
RISK = "/api/ai/copyright-check"
GUEST = guard.DOCTOR
LISTING = dict(marketplace="redbubble", title="Cat", description="Cat and mug", tags=["cat"])
AUTH = {"authorization": "Bearer synthetic-test-session"}
USER = AuthUser("local-user", None, "synthetic-test-session")


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(routes.router)
    app.include_router(listing_doctor.router)
    app.add_middleware(guard.AIRequestGuard)
    with (patch.object(guard, "gate", new_callable=AsyncMock) as gate,
          patch.object(routes, "_reserve_ai_token", side_effect=AssertionError("unexpected charge")),
          patch.object(listing_doctor, "reserve_guest", side_effect=AssertionError("unexpected guest call")),
          TestClient(app) as session):
        session.admission = gate
        yield session


@pytest.mark.parametrize("path", [SAVED, DRAFT, RISK, guard.HISTORY])
def test_direct_access(client, path):
    assert client.post(path, json={}).status_code == 401


@pytest.mark.parametrize("token", ["forged", "expired"])
@pytest.mark.parametrize("path", [GUEST, SAVED, DRAFT, RISK])
def test_rejected_supabase_session_never_becomes_guest(client, path, token):
    denied = httpx.Response(401, json={"message": token})
    with patch("app.core.auth.httpx.AsyncClient.get", new_callable=AsyncMock, return_value=denied) as auth:
        result = client.post(path, headers={"Authorization": "Bearer " + token}, json=LISTING)
        assert result.status_code == 401
        auth.assert_awaited_once()
        assert client.admission.await_args.args[0][0]["name"] == "repeated_denials"


def test_invalid_origin_and_size_before_parsing(client):
    assert client.post(GUEST, json=LISTING, headers={"Origin": "https://invalid.example"}).status_code == 403
    assert client.post(GUEST, json={"data": "x"*33000}).status_code == 413
    assert client.post(GUEST, content=iter([b"x"*17000, b"x"*17000]),
                       headers={"content-type": "application/json"}).status_code == 413
    assert client.post(GUEST, json=LISTING, headers={"content-encoding": "gzip"}).status_code == 415


def test_no_forged_forwarding_headers(client):
    request = Request({"type":"http", "client":("192.0.2.1", 1),
                       "headers":[(b"cf-connecting-ip", b"192.0.2.99")]})
    assert rate_limiter.client_ip(request) == "192.0.2.1"
    client.post(GUEST, json={})
    bucket = client.admission.await_args_list[0].args[1]
    client.admission.reset_mock()
    client.post(GUEST, json={}, headers={"X-Forwarded-For":"192.0.2.4","CF-Connecting-IP":"192.0.2.5"})
    assert bucket == client.admission.await_args_list[0].args[1]


def test_owned_design_and_platform(client):
    with (patch.object(guard, "get_current_user", return_value=USER),
          patch.object(routes, "_require_marketplace_access") as access,
          patch.object(routes.supabase_service, "get_design_for_user", create=True, return_value=None) as lookup):
        for path in [SAVED, RISK]:
            assert client.post(path, json={"design_id":"other"}, headers=AUTH).status_code == 404
            lookup.assert_called_with("other", USER.id)
        assert client.post(RISK, json={"image_r2_key":"users/another/file.png"}, headers=AUTH).status_code == 403
        access.side_effect = HTTPException(403)
        assert client.post(SAVED, json={"design_id":"own"}, headers=AUTH).status_code == 403


def test_invalid_ai_fields_and_metadata(client):
    with patch.object(guard, "get_current_user", return_value=USER), patch.object(routes, "_require_marketplace_access"):
        for fields in [{"model":"other"}, {"current_metadata":{"url":"invalid"}}, {"current_metadata":{"tags":[{}]}}]:
            assert client.post(SAVED, headers=AUTH, json={"design_id":"a", **fields}).status_code == 422
        assert client.post(RISK, headers=AUTH, json={"image_url":"invalid"}).status_code == 422
        assert client.post(RISK, headers=AUTH, json={"image_base64":"YWJj"}).status_code == 422
        assert client.post(DRAFT, headers=AUTH, files={"current_metadata":(None,'{"model":"other"}')}).status_code == 400
        assert client.post(DRAFT, headers=AUTH, files={"extra":(None,"bad")}).status_code == 422


@pytest.mark.parametrize("override", [
    {"success":False, "error-codes":["timeout-or-duplicate"]}, {"hostname":"other.example"},
    {"action":"other"}, {"success":"true"},
])
def test_challenge_denials(client, override):
    payload = {"success":True, "hostname":"podpilot.space", "action":"listing_doctor", **override}
    response = httpx.Response(200, json=payload, request=httpx.Request("POST","https://example.test/"))
    with (patch.object(guard, "SECRET","dummy"), patch.object(guard.httpx.AsyncClient,"post",return_value=response)):
        assert client.post(GUEST, json=LISTING).status_code == 403
        result = client.post(GUEST, json=LISTING, headers={"X-Turnstile-Token":"challenge"})
        assert result.status_code == 403


def test_repeated_valid_challenge_blocked_before_second_provider_call(client):
    seen = set()
    async def admit(rules, *args, **kwargs):
        for item in rules:
            if item["name"] == "challenge_replay":
                if item["bucket"] in seen:
                    raise HTTPException(429)
                seen.add(item["bucket"])
    client.admission.side_effect = admit
    response = httpx.Response(200, json={"success":True,"hostname":"podpilot.space","action":"listing_doctor"},
                              request=httpx.Request("POST","https://example.test/"))
    with (patch.object(guard, "SECRET","dummy"), patch.object(guard.httpx.AsyncClient,"post",return_value=response),
          patch.object(listing_doctor,"configured",return_value=True),
          patch.object(listing_doctor,"reserve_guest"), patch.object(listing_doctor,"analyze",return_value={"ok":True}) as ai):
        for expected in [200,429]:
            assert client.post(GUEST,json=LISTING,headers={"X-Turnstile-Token":"challenge"}).status_code == expected
        ai.assert_awaited_once()


def test_auth_without_challenge_and_safe_failure(client):
    with (patch.object(guard,"get_current_user",return_value=USER),
          patch.object(routes,"_require_marketplace_access"),
          patch.object(routes.supabase_service,"get_design_for_user",create=True,return_value={"marketplace":"redbubble"}),
          patch.object(routes.cdn_service,"sign_design_image_url",return_value=""),
          patch("app.services.image_preview_service.ensure_ai_preview_for_design",return_value=("", "", False)),
          patch.object(routes,"_reserve_ai_token",return_value={}),
          patch.object(routes,"_refund_ai_token") as refund,
          patch.object(routes.ai_telemetry_service,"record_request"),
          patch.object(routes,"generate_listing_content",side_effect=TimeoutError("private-provider-error"))):
        result = client.post(SAVED,headers=AUTH,json={"design_id":"own"})
        assert result.status_code == 503
        assert "private-provider-error" not in result.text
        refund.assert_called_once()
        assert client.admission.await_args.kwargs["release"]


def test_outage_and_alerts(caplog):
    with patch.object(guard, "admin_client", side_effect=RuntimeError("private-db-error")):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(guard.gate([], "anonymous"))
        assert exc.value.status_code == 503
        assert "shared_store_unavailable" in caplog.text and "private-db-error" not in caplog.text


def test_model_and_output_limits():
    with pytest.raises(ValueError):
        config.allowed_listing_model("not-on-the-list")
    with pytest.raises(openrouter_service.OpenRouterListingError):
        openrouter_service._parse_json_response("x"*32769)



def test_bounded_provider_stream():
    from app.services.ai_http import limited
    async def run():
        async def oversized(request):
            return httpx.Response(200, content=b"x"*65537)
        async with httpx.AsyncClient(transport=httpx.MockTransport(oversized)) as client:
            with pytest.raises(httpx.HTTPError):
                await limited(client, "GET", "https://example.test", maximum=65536)
    asyncio.run(run())


def test_parallel_admission_across_independent_requests():
    # Keep one operation open while another request competes for the same lease.
    async def exercise():
        active = set()
        async def store(rules, key, lease=None, release=False):
            if release:
                active.remove(key)
            elif key in active:
                raise HTTPException(429)
            else:
                active.add(key)
        started, finish = asyncio.Event(), asyncio.Event()
        async def operation(title):
            req = Request({"type":"http","path":GUEST,"headers":[],"client":("192.0.2.1",1)})
            async with guard.generation(req, "account", {"title":title}):
                started.set()
                await finish.wait()
        with patch.object(guard, "gate", side_effect=store):
            first = asyncio.create_task(operation("first"))
            await asyncio.wait_for(started.wait(), 2)
            with pytest.raises(HTTPException) as exc:
                await operation("second")
            assert exc.value.status_code == 429
            finish.set()
            await first
            assert not active
    asyncio.run(exercise())


def test_shared_limiter_never_uses_local_fallback(client):
    client.admission.side_effect = HTTPException(429, "Wait", headers={"Retry-After":"60"})
    with patch.object(guard, "get_current_user") as auth:
        response = client.post(SAVED, headers=AUTH, json={"design_id":"owned"})
        assert response.status_code == 429 and response.headers["retry-after"] == "60"
        auth.assert_not_called()


def test_unconfigured_turnstile_stops_guests(client):
    with patch.object(guard, "SECRET",""):
        assert client.post(GUEST, json=LISTING).status_code == 503
