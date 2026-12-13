"""Verify the public website challenge without handling user passwords."""
from typing import Literal

from fastapi import APIRouter, Request
from app.services import ai_security as security

router = APIRouter()


@router.post("/api/auth/challenge/{action}")
async def check(request: Request, action: Literal["signin", "signup", "forgot"]):
    ip = security.opaque("auth-widget:" + (request.client.host if request.client else "unknown"))
    await security.gate([security.rule("auth_challenge", ip, 30)], ip)
    await security.verify_guest(request, action="auth_" + action)
    return {"verified": True}
