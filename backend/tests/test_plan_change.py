import unittest
from unittest.mock import patch

import httpx
from fastapi import HTTPException

from app.services.plan_change import change


class PlanChangeTest(unittest.TestCase):
    def setUp(self):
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
        with patch("app.services.plan_change.time.monotonic", return_value=0):
            token = change(self.client, self.row, "user", "new")["token"]
        with patch("app.services.plan_change.time.monotonic", return_value=181):
            self.assertRaises(HTTPException, change, self.client, self.row, "user", "new", token)
        self.assertEqual(self.writes, 0)
