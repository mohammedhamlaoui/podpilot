import sys
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
if "app.services.supabase_service" not in sys.modules:
    stub = types.ModuleType("app.services.supabase_service")
    stub.admin_client = MagicMock()
    sys.modules["app.services.supabase_service"] = stub

from app.services import admin_operations_service as ops


class AdminOperationsTests(unittest.TestCase):
    def test_missing_mount_is_unavailable_not_zero(self):
        with patch.object(ops.os.path, "ismount", return_value=False), patch.object(ops.supabase_service, "admin_client", side_effect=RuntimeError()), patch.object(ops.r2_service._client, "get_paginator", side_effect=RuntimeError()), patch.object(ops.httpx, "get", side_effect=RuntimeError()):
            result = ops.storage_status()
        self.assertEqual(result["oracle"]["status"], "unavailable")
        self.assertNotIn("used_bytes", result["oracle"])
        self.assertEqual(result["reservations"]["r2"]["status"], "unavailable")

    def test_live_summary_rejects_unconfigured_key(self):
        with patch.object(ops.config, "PADDLE_API_KEY", ""):
            self.assertEqual(ops.paddle_live_summary()["status"], "unavailable")

    def test_live_summary_only_counts_completed_charges(self):
        response = MagicMock()
        response.json.return_value = {"data": [
            {"status": "completed", "currency_code": "USD", "details": {"totals": {"grand_total": "499"}}},
            {"status": "ready", "currency_code": "USD", "details": {"totals": {"grand_total": "999"}}},
        ], "meta": {"pagination": {"has_more": False}}}
        response.raise_for_status.return_value = None
        with patch.object(ops.config, "PADDLE_ENVIRONMENT", "production"), patch.object(ops.config, "PADDLE_API_KEY", "test_key"), patch.object(ops.httpx, "Client") as client:
            client.return_value.__enter__.return_value.get.return_value = response
            result = ops.paddle_live_summary()
        self.assertEqual(result["gross_usd_minor"], 499)
        self.assertEqual(result["completed_count"], 1)
        self.assertEqual(result["refund_status"], "unavailable")

    def test_paddle_error_does_not_fabricate_zero(self):
        with patch.object(ops.config, "PADDLE_ENVIRONMENT", "production"), patch.object(ops.config, "PADDLE_API_KEY", "test_key"), patch.object(ops.httpx, "Client") as client:
            client.return_value.__enter__.return_value.get.side_effect = ops.httpx.ConnectError("offline")
            result = ops.paddle_live_summary()
        self.assertEqual(result["status"], "unavailable")
        self.assertNotIn("gross_usd_minor", result)

    def test_live_transactions_are_paginated_and_sanitized(self):
        rows = [{"id": f"txn_{i}", "customer_id": "ctm_1", "subscription_id": None,
                 "status": "ready", "currency_code": "USD", "created_at": "2026-11-29T00:00:00Z",
                 "details": {"totals": {"grand_total": "899"}}, "custom_data": {"private": "do-not-return"}}
                for i in range(3)]
        with patch.object(ops.config, "PADDLE_ENVIRONMENT", "production"), patch.object(ops.config, "PADDLE_API_KEY", "test_key"), patch.object(ops, "_paddle_transactions", return_value=rows):
            result = ops.paddle_live_transactions(2, 2)
        self.assertEqual(result["total"], 3)
        self.assertEqual([item["paddle_transaction_id"] for item in result["items"]], ["txn_2"])
        self.assertNotIn("custom_data", result["items"][0])

    def test_live_transactions_error_is_unavailable(self):
        with patch.object(ops.config, "PADDLE_ENVIRONMENT", "production"), patch.object(ops.config, "PADDLE_API_KEY", "test_key"), patch.object(ops, "_paddle_transactions", side_effect=ops.httpx.ConnectError("offline")):
            result = ops.paddle_live_transactions(1, 25)
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["items"], [])


if __name__ == "__main__":
    unittest.main()
