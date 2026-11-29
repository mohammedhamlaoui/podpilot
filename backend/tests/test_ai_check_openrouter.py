import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
for name in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
    os.environ.setdefault(name, f"test-{name.lower()}")

from app.services import ai_copyright_service as service


class _Response:
    status_code = 200

    def json(self):
        return {"choices": [{"message": {"content": '{"result":"SAFE","score":2,"reason":"No obvious IP.","risky_terms":[],"matched_categories":[],"recommendation":"Review before publishing."}'}}]}


class _Client:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def post(self, url, *, headers, json):
        assert url == "https://openrouter.ai/api/v1/chat/completions"
        assert headers["Authorization"] == "Bearer test-key"
        assert json["model"] == "google/gemini-2.5-flash-lite"
        assert "PodPilot's AI copyright" in json["messages"][0]["content"][0]["text"]
        return _Response()


class OpenRouterAICheckTests(unittest.IsolatedAsyncioTestCase):
    async def test_check_uses_openrouter_and_preserves_result(self):
        with (
            patch.object(service, "AI_PROVIDER", "openrouter"),
            patch.object(service, "OPENROUTER_API_KEY", "test-key"),
            patch.object(service, "OPENROUTER_MODEL", "google/gemini-2.5-flash-lite"),
            patch.object(service.httpx, "AsyncClient", return_value=_Client()),
        ):
            result = await service.check_copyright_risk(metadata={"title": "Friendly dinosaur", "platform": "teepublic"})
        self.assertEqual(result["result"], "SAFE")
        self.assertEqual(result["score"], 2)

    async def test_missing_key_does_not_call_provider(self):
        with patch.object(service, "AI_PROVIDER", "openrouter"), patch.object(service, "OPENROUTER_API_KEY", ""):
            with self.assertRaisesRegex(service.AICopyrightRiskError, "not configured"):
                await service.check_copyright_risk(metadata={"title": "Test"})
