"""Public support form. The recipient and sender are server configuration only."""
import asyncio
import os
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.services import ai_security as security

router = APIRouter()
UNAVAILABLE = "Could not confirm delivery. Please email support@podpilot.space."


class Contact(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    firstName: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f\x7f]+$")
    lastName: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f\x7f]+$")
    email: str = Field(max_length=254, pattern=r"^[a-zA-Z0-9_+.%'-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$")
    topic: Literal["technical", "billing", "account", "feature", "refund", "other"]
    message: str = Field(min_length=1, max_length=5000, pattern=r"^[^\x00]+$")


async def send_contact(form: Contact):
    key = os.getenv("CONTACT_RESEND_KEY")
    recipient = os.getenv("CONTACT_RECIPIENT")
    sender = os.getenv("CONTACT_SENDER")
    if not (key and recipient and sender):
        raise HTTPException(503, UNAVAILABLE)
    payload = {
        "from": f"PodPilot Contact <{sender}>",
        "to": [recipient],
        "reply_to": form.email,
        "subject": f"PodPilot contact - {form.topic.title()}",
        "text": (f"Name: {form.firstName} {form.lastName}\nEmail: {form.email}\n"
                 f"Topic: {form.topic}\n\n{form.message}"),
    }
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await asyncio.wait_for(client.post(
                "https://api.resend.com/emails", json=payload,
                headers={"Authorization": f"Bearer {key}"},
            ), timeout=12)
            response.raise_for_status()
            result = response.json()
            if isinstance(result, dict) and result.get("id"):
                return result["id"]
    except (httpx.HTTPError, TimeoutError, ValueError):
        pass
    raise HTTPException(502, UNAVAILABLE)


@router.post("/api/contact")
async def submit_contact(request: Request):
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Expected JSON.")
    ip = security.opaque("contact:" + (request.client.host if request.client else "unknown"))
    await security.gate([security.rule("contact_attempt", ip, 10)], ip)
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 24576:
            raise HTTPException(413, "Please shorten your message.")
        body.extend(chunk)
    try:
        form = Contact.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, "Check your name, email, topic and message.") from None
    await security.verify_guest(request, action="contact")
    await security.gate([security.rule("contact_send", ip, 5, 3600),
                         security.rule("contact_total", "all", 100, 3600)], ip)
    await send_contact(form)
    return {"sent": True}
