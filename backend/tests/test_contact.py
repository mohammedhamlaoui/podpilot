from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.api import contact


@pytest.fixture
def client(monkeypatch):
    app = FastAPI()
    app.include_router(contact.router)
    monkeypatch.setenv("CONTACT_RESEND_KEY", "fixture")
    monkeypatch.setenv("CONTACT_RECIPIENT", "owner@example.com")
    monkeypatch.setenv("CONTACT_SENDER", "contact@example.com")
    monkeypatch.setattr(contact.security, "gate", AsyncMock())
    monkeypatch.setattr(contact.security, "verify_guest", AsyncMock())
    return TestClient(app)


form = dict(firstName="Test", lastName="User", email="visitor@example.com",
            topic="billing", message="Question")


def test_delivery(client):
    with patch.object(httpx.AsyncClient, "post", return_value=httpx.Response(
            200, json={"id": "test"}, request=httpx.Request("POST", "https://example.com"))) as post:
        assert client.post("/api/contact", json=form).json() == {"sent": True}
        data = post.call_args.kwargs["json"]
        assert data["to"] == ["owner@example.com"] and data["reply_to"] == form["email"]
        assert contact.security.verify_guest.call_args.kwargs["action"] == "contact"


def test_rejections(client):
    with patch.object(contact, "send_contact") as send:
        for invalid in [dict(firstName=" "), dict(email="broken"), dict(to="other"), dict(topic="x")]:
            assert client.post("/api/contact", json={**form, **invalid}).status_code == 422
        assert client.post("/api/contact", json={"message": "a"*25000}).status_code == 413
        contact.security.verify_guest.side_effect = HTTPException(403)
        assert client.post("/api/contact", json=form).status_code == 403
        contact.security.gate.side_effect = HTTPException(429)
        assert client.post("/api/contact", json=form).status_code == 429
        send.assert_not_called()


def test_no_false_success(client):
    with patch.object(httpx.AsyncClient, "post", side_effect=httpx.TimeoutException("private")):
        result = client.post("/api/contact", json=form)
        assert result.status_code == 502 and "private" not in result.text
