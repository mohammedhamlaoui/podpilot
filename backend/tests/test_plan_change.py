import unittest
import json
from datetime import datetime, timedelta, timezone
import tempfile
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi import HTTPException

from app.services.plan_change import change


class PlanChangeTest(unittest.TestCase):
    def intro_client(self, *, prorate=False, invalid=False, renewed=False, wrong_owner=False, allowed=True):
        now = datetime.now(timezone.utc)
        period = {"starts_at": (now-timedelta(days=15)).isoformat(),
                  "ends_at": (now+timedelta(days=15)).isoformat()}
        self.discounts = {}
        self.body = None

        def handle(req):
            path = req.url.path
            body = json.loads(req.content) if req.content else {}
            if path == "/":
                permissions = ["discount.write"] if allowed else []
                return httpx.Response(200, json={"data":{"caller":{"permissions":permissions}}})
            if path == "/transactions/txn_original":
                return httpx.Response(200, json={"data":{
                    "subscription_id":self.row["paddle_subscription_id"],
                    "customer_id":"other" if wrong_owner else "owner", "status":"completed",
                    "items":[{"price":{"id":"old"}}], "currency_code":"USD", "discount_id":"dsc_original",
                    "billing_period":period, "details":{"totals":{"subtotal":"899", "discount":"400"}}}})
            if path == "/discounts":
                self.assertFalse(body["enabled_for_checkout"])
                self.assertFalse(body["recur"])
                self.assertEqual(body["restrict_to"], ["new"])
                ident = "dsc_" + body["amount"]
                self.discounts[ident] = int(body["amount"])
                return httpx.Response(201, json={"data":dict(body, id=ident)})
            data = self.paddle(req).json()["data"]
            if req.method == "GET":
                data.update(current_billing_period=period, custom_data={"intro_offer":"launch"},
                            started_at=(now-timedelta(days=45 if renewed else 15)).isoformat())
            elif path.endswith("/preview"):
                discount = self.discounts.get(body.get("discount",{}).get("id"),0)
                if prorate:
                    discount //= 2
                data["immediate_transaction"]["details"]["totals"]["grand_total"] = str(300-discount)
                data["next_transaction"]["details"]["totals"]["grand_total"] = "599" if invalid and discount else "1099"
                data["recurring_transaction_details"]["totals"]["grand_total"] = "1099"
            else:
                self.body = body
            return httpx.Response(200, json={"data":data})
        client = httpx.Client(base_url="https://example.test", transport=httpx.MockTransport(handle))
        self.addCleanup(client.close)
        return (client, self.row, "user", "new")

    @patch("app.services.plan_change._first_purchase", return_value="txn_original")
    def test_half_month_intro_upgrade(self, purchase):
        args = self.intro_client()
        banner = change(*args, solo_upgrade=True, display_only=True)
        self.assertEqual(banner["due"], 50)
        self.assertNotIn("token", banner)
        self.assertFalse(self.discounts)
        quote = change(*args, solo_upgrade=True)
        self.assertEqual((quote["due"], quote["next"]), (50,1099))
        self.assertEqual(self.writes, 0)
        change(*args, quote["token"], solo_upgrade=True)
        self.assertEqual(self.writes, 1)
        self.assertEqual(self.body["discount"], {"id":"dsc_250","effective_from":"immediately"})
        self.assertEqual(self.discounts, {"dsc_250":250})

    @patch("app.services.plan_change._first_purchase", return_value="txn_original")
    def test_prorated_discount_is_repreviewed(self, purchase):
        args = self.intro_client(prorate=True)
        self.assertEqual(change(*args, solo_upgrade=True)["due"], 50)
        self.assertEqual(self.discounts["dsc_500"], 500)

    @patch("app.services.plan_change._first_purchase", return_value="txn_original")
    def test_mismatch_blocks_charge(self, purchase):
        for args in (self.intro_client(wrong_owner=True), self.intro_client(invalid=True)):
            self.assertRaises(HTTPException, change, *args, solo_upgrade=True)
        self.assertEqual(self.writes, 0)

    def test_no_intro_after_renewal(self):
        args = self.intro_client(renewed=True)
        self.assertNotIn("intro", change(*args, solo_upgrade=True))
        self.assertFalse(self.discounts)

    @patch("app.services.plan_change._first_purchase", return_value="txn_original")
    def test_no_unavailable_offer_in_banner(self, purchase):
        args = self.intro_client(allowed=False)
        self.assertEqual(change(*args, solo_upgrade=True, display_only=True), {"available": False})
        self.assertEqual(self.writes, 0)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        storage = patch("app.services.plan_change.QUOTE_DB", Path(folder.name) / "quotes.sqlite3")
        storage.start()
        self.addCleanup(storage.stop)
        self.row = dict(paddle_subscription_id="sub_" + "a"*26, paddle_customer_id="owner",
                        paddle_price_id="old", status="active")
        self.amount = "200"
        self.writes = 0
        self.client = httpx.Client(base_url="https://example.test", transport=httpx.MockTransport(self.paddle))
        self.addCleanup(self.client.close)

    def paddle(self, req):
        current = dict(id=self.row["paddle_subscription_id"], customer_id="owner", status="active",
                       collection_mode="automatic", currency_code="USD",
                       items=[dict(price={"id": "old"}, quantity=1)])
        if req.url.path.endswith("/preview"):
            self.assertEqual(req.method, "PATCH")
            totals = dict(currency_code="USD", grand_total=self.amount)
            txn = dict(details={"totals": totals}, billing_period={"starts_at":"2027-01-18T00:00:00Z"})
            return httpx.Response(200, json={"data":dict(immediate_transaction=txn, next_transaction=txn,
                                  recurring_transaction_details={"totals":totals})})
        if req.method == "PATCH":
            self.writes += 1
            self.assertIn(b"prevent_change", req.content)
            current["items"][0]["price"]["id"] = "new"
        return httpx.Response(200, json={"data":current})

    def test_confirm_once(self):
        quote = change(self.client, self.row, "user", "new")
        self.assertEqual(self.writes, 0)
        self.assertEqual(quote["due"], 200)
        args = (self.client, self.row, "user", "new", quote["token"])
        self.assertTrue(change(*args)["updated"])
        self.assertRaises(HTTPException, change, *args)
        self.assertEqual(self.writes, 1)

    def test_invalid_changes(self):
        token = change(self.client, self.row, "user", "new")["token"]
        for uid, target in [("other", "new"), ("user", "different"), ("user", "old")]:
            self.assertRaises(HTTPException, change, self.client, self.row, uid, target, token)
        self.amount = "201"
        self.assertRaises(HTTPException, change, self.client, self.row, "user", "new", token)
        self.row["paddle_customer_id"] = "other"
        self.assertRaises(HTTPException, change, self.client, self.row, "user", "new")
        self.assertEqual(self.writes, 0)

    def test_expired_quote(self):
        with patch("app.services.plan_change.time.time", return_value=0):
            token = change(self.client, self.row, "user", "new")["token"]
        with patch("app.services.plan_change.time.time", return_value=181):
            self.assertRaises(HTTPException, change, self.client, self.row, "user", "new", token)
        self.assertEqual(self.writes, 0)

    @patch("app.services.plan_change._sync_verified")
    @patch("app.services.plan_change.time.sleep")
    def test_timeout_reads_back_without_second_write(self, sleep, sync):
        def delayed(req):
            response = self.paddle(req)
            if self.writes and req.method == "PATCH":
                raise httpx.ReadTimeout("lost response")
            if self.writes and sleep.called:
                data = response.json()["data"]
                data["items"][0]["price"]["id"] = "new"
                return httpx.Response(200, json={"data":data})
            return response

        with httpx.Client(base_url="https://example.test", transport=httpx.MockTransport(delayed)) as client:
            args = (client, self.row, "user", "new")
            token = change(*args)["token"]
            self.assertTrue(change(*args, token)["updated"])
            sync.assert_called_once()
            self.assertEqual(self.writes, 1)

    @patch("app.services.plan_change._sync_verified")
    @patch("app.services.plan_change.time.sleep")
    def test_unresolved_timeout_fails_closed(self, sleep, sync):
        def lost(req):
            response = self.paddle(req)
            if self.writes and req.method == "PATCH":
                raise httpx.ReadTimeout("lost response")
            return response

        with httpx.Client(base_url="https://example.test", transport=httpx.MockTransport(lost)) as client:
            args = (client, self.row, "user", "new")
            token = change(*args)["token"]
            with self.assertRaises(HTTPException) as error:
                change(*args, token)
            self.assertEqual(error.exception.status_code, 502)
            self.assertRaises(HTTPException, change, *args, token)
            sync.assert_not_called()
            self.assertEqual(self.writes, 1)

    def test_confirm_after_restart(self):
        from app.services.plan_change import QUOTE_DB
        script = '''
import sys
from pathlib import Path
from app.services import plan_change
sys.path.insert(0, "tests")
from test_plan_change import PlanChangeTest
case = PlanChangeTest()
try:
    case.setUp()
    plan_change.QUOTE_DB = Path(sys.argv[1])
    print(plan_change.change(case.client, case.row, "user", "new")["token"])
finally:
    case.doCleanups()
'''
        token = subprocess.check_output([sys.executable, "-c", script, str(QUOTE_DB)],
                                        cwd=Path(__file__).resolve().parents[1], text=True).strip()
        self.assertTrue(change(self.client, self.row, "user", "new", token)["updated"])
        self.assertEqual(self.writes, 1)
