"""Shared AI admission control. Only opaque keys are sent to the security RPC."""
import asyncio
import hashlib
import hmac
import json
import logging
import os
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
from fastapi import HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from app.core.auth import get_current_user
from app.core.config import ALLOWED_ORIGINS, SUPABASE_SERVICE_ROLE_KEY
from app.services.supabase_service import admin_client

log = logging.getLogger("podpilot.ai.security")
DOCTOR = "/api/listing-doctor/analyze"
HISTORY = "/api/listing-doctor/history"
ROUTES = {
    "/api/ai/listing-content": ("saved", 65536),
    "/api/ai/listing-content/draft": ("draft", 26 * 1024**2),
    "/api/ai/copyright-check": ("copyright", 21 * 1024**2),
    DOCTOR: ("doctor", 32768),
    HISTORY: ("history", 65536),
}


def setting(name, default):
    value = int(os.getenv("AI_" + name, str(default)))
    if not 1 <= value <= 1000000:
        raise ValueError("Invalid AI control: " + name)
    return value


TIMEOUT = setting("TIMEOUT_SECONDS", 180)
COOLDOWN = setting("COOLDOWN_SECONDS", 60)
SECRET = os.getenv("TURNSTILE_SECRET_KEY", "").strip()
HOSTS = frozenset(h.strip().lower() for h in os.getenv(
    "TURNSTILE_HOSTNAMES", "podpilot.space,www.podpilot.space").split(",") if h.strip())


def require_owned_key(user_id, key):
    if (not isinstance(key, str) or not key.startswith(f"users/{user_id}/")
            or any(part in {"", ".", ".."} for part in key.split("/"))
            or any(ch in key for ch in ("\\", "\x00"))):
        raise HTTPException(403, "Image not available.")


def opaque(value):
    return hmac.digest(SUPABASE_SERVICE_ROLE_KEY.encode(), ("ai-guard:" + value).encode(), "sha256").hex()


def event(reason, key, *, alert=False):
    level = logging.ERROR if alert and os.getenv("AI_SECURITY_ALERTS", "true").lower() == "true" else logging.WARNING
    log.log(level, "ai_security event=%s subject=%s", reason, key[:12])


def rule(name, key, limit, seconds=60, **kwargs):
    return dict(name=name, bucket=name + ":" + key, limit=limit, seconds=seconds, **kwargs)


async def gate(rules, key, lease=None, release=False):
    def execute():
        return admin_client().rpc("ai_security_gate", {
            "rules": rules, "lease_id": lease, "release_only": release,
        }).execute().data

    try:
        result = await asyncio.wait_for(run_in_threadpool(execute), timeout=5)
        if not isinstance(result, dict):
            raise ValueError()
    except Exception:
        event("shared_store_unavailable", key, alert=True)
        if release:
            return  # Leases also expire after process loss.
        raise HTTPException(503, "AI checks temporarily unavailable.") from None
    if result:
        reason = result.get("reason")
        allowed = {r["name"] for r in rules} | {"cooldown"}
        event(reason if reason in allowed else "limit", key, alert=reason != "cooldown")
        raise HTTPException(429, "Too many requests. Please try again later.",
                            headers={"Retry-After": str(max(1, int(result.get("retry", 60))))})


async def verify_guest(request, *, action="listing_doctor"):
    ip = request.client.host if request.client else "unknown"
    key = opaque(ip)
    tokens = request.headers.getlist("x-turnstile-token")
    if not SECRET or not HOSTS:
        raise HTTPException(503, "Guest verification unavailable. Sign in or try later.")
    if len(tokens) != 1 or not 1 <= len(tokens[0].strip()) <= 2048:
        event("missing_challenge", key)
        raise HTTPException(403, "Please complete the security check.")
    token = tokens[0].strip()
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await asyncio.wait_for(client.post(
                "https://challenges.cloudflare.com/turnstile/v0/siteverify",
                data={"secret": SECRET, "response": token, "remoteip": ip},
            ), timeout=7)
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError, TimeoutError):
        event("challenge_unavailable", key, alert=True)
        raise HTTPException(503, "Security check unavailable. Try again.") from None
    if not (isinstance(data, dict) and data.get("success") is True
            and isinstance(data.get("hostname"), str) and data["hostname"].lower() in HOSTS
            and data.get("action") == action):
        event("invalid_challenge", key)
        raise HTTPException(403, "Security check failed or expired. Please retry.")
    # Siteverify enforces token expiry and single use. Keep a second shared replay guard.
    await gate([rule("challenge_replay", opaque(token), 1, 310)], key)


@asynccontextmanager
async def generation(request, user_id, data, image=None):
    endpoint = ROUTES[request.url.path.rstrip("/")][0]
    ip = opaque(request.client.host if request.client else "unknown")
    actor = opaque("user:" + user_id) if user_id else ip
    fingerprint = hashlib.sha256()
    for part in json.JSONEncoder(sort_keys=True, separators=(",", ":")).iterencode(data):
        fingerprint.update(part.encode())
    if image:
        fingerprint.update(image)
    identity = opaque(endpoint + actor + fingerprint.hexdigest())
    lease = str(uuid4())
    lifetime = TIMEOUT + 120
    rules = [
        rule("user" if user_id else "guest", actor, setting("USER_RPM", 10) if user_id else setting("GUEST_RPM", 3)),
        rule("duplicate", identity, 1, setting("DUPLICATE_SECONDS", 8)),
        rule("actor_busy", actor, setting("USER_CONCURRENT", 1) if user_id else 1, lifetime, leased=True),
        rule("ip_busy", ip, setting("IP_CONCURRENT", 5), lifetime, leased=True),
        rule("provider_busy", "all", setting("MAX_CONCURRENT", 16), lifetime, leased=True),
    ]
    await gate(rules, actor, lease)
    try:
        yield
    finally:
        await asyncio.shield(gate([], actor, lease, release=True))


async def bounded(operation):
    return await asyncio.wait_for(operation, timeout=TIMEOUT)


class AIRequestGuard:
    """Authenticate and bound AI bodies before FastAPI parses JSON or multipart."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope["path"].rstrip("/") if scope["type"] == "http" else ""
        history_read = (path == HISTORY or path.startswith(HISTORY + "/")) and scope.get("method") in ("GET", "DELETE")
        if not history_read and (scope.get("method") != "POST" or path not in ROUTES):
            return await self.app(scope, receive, send)
        request = Request(scope, receive)
        request.state.ai_guarded = True
        endpoint, maximum = ("history_read", 0) if history_read else ROUTES[path]
        key = opaque(request.client.host if request.client else "unknown")
        failure = rule("repeated_denials", key, setting("DENIAL_THRESHOLD", 8),
                       cooldown=COOLDOWN)
        try:
            await gate([
                rule("history_ip" if history_read else "ip_frequency", key,
                     setting("HISTORY_IP_RPM", 120) if history_read else setting("IP_RPM", 40), cooldown=COOLDOWN),
                rule(endpoint + "_frequency", key, setting(endpoint.upper() + "_RPM", 120 if history_read else 20)),
                dict(failure, check_only=True),
            ], key)
            headers = request.headers
            origins = headers.getlist("origin")
            if origins and (len(origins) != 1 or origins[0] not in ALLOWED_ORIGINS):
                raise HTTPException(403, "Origin not permitted.")
            if len(headers.getlist("authorization")) > 1:
                raise HTTPException(401, "Invalid authentication.")
            if path != DOCTOR or "authorization" in headers:
                request.state.ai_user = await get_current_user(request, headers.get("authorization"))
            else:
                await gate([rule("guest_frequency", key, setting("GUEST_RPM", 3), cooldown=COOLDOWN)], key)
            if history_read:
                actor = opaque(request.state.ai_user.id)
                await gate([rule("history_user", actor, setting("HISTORY_USER_RPM", 60))], actor)
            if headers.get("content-encoding", "identity").lower() != "identity":
                raise HTTPException(415, "Unsupported content encoding.")
            expected = "multipart/form-data" if endpoint == "draft" else "application/json"
            if not history_read and headers.get("content-type", "").split(";")[0].strip().lower() != expected:
                raise HTTPException(415, "Invalid content type.")
            lengths = headers.getlist("content-length")
            if lengths and (len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit()
                            or len(lengths[0]) > 10 or int(lengths[0]) > maximum):
                raise HTTPException(413, "Request too large.")

            async def read():
                body = bytearray()
                async for chunk in request.stream():
                    if len(chunk) > maximum - len(body):
                        raise HTTPException(413, "Request too large.")
                    body.extend(chunk)
                return bytes(body)
            body = await asyncio.wait_for(read(), timeout=setting("BODY_TIMEOUT_SECONDS", 45))
        except TimeoutError:
            return await JSONResponse({"detail": "Request timed out."}, 408)(scope, receive, send)
        except HTTPException as exc:
            if exc.status_code in (401, 403, 413):
                await self.denied(key, failure, exc.status_code)
            response_headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                "X-Frame-Options": "DENY", **(exc.headers or {})}
            return await JSONResponse({"detail": exc.detail}, exc.status_code,
                                      headers=response_headers)(scope, receive, send)

        async def replay():
            nonlocal body
            if body is None:
                return await receive()
            chunk, body = body, None
            return {"type": "http.request", "body": chunk, "more_body": False}

        async def monitored(message):
            if message["type"] == "http.response.start":
                status = message["status"]
                if status in (401, 403, 413, 422):
                    await self.denied(key, failure, status)
                if status == 429:
                    event("rate_rejected", key)
                message["headers"].append((b"cache-control", b"no-store"))
            await send(message)
        await self.app(scope, replay, monitored)

    @staticmethod
    async def denied(key, failure, status):
        event({401: "invalid_auth", 403: "unauthorized", 413: "oversized", 422: "invalid_input"}[status], key)
        try:
            await gate([failure], key)
        except HTTPException:
            pass  # Keep the original denial and its status.
