import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from app.api import plan_offers as p, recovery


class PlanOffers(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, RECOVERY_DB=tmp.name+"/offers.db")
        env.start()
        self.addCleanup(env.stop)
        recovery.migrate()
        recovery.migrate()
        self.owner = SimpleNamespace(user_id="owner")

    def change(self, row, action):
        return p.edit(row["plan"],p.Edit(action=action,version=row["version"],days=4,cents=299),self.owner)

    @patch.object(p,"verify")
    def test_schedule(self, verify):
        for plan in ["annual", *p.BASE]:
            row = self.change(p.state(plan),"start")
            self.assertTrue(row["active"])
            self.assertEqual(p.datetime.fromisoformat(row["ends_at"])-p.datetime.fromisoformat(row["starts_at"]),p.timedelta(days=4))
            paused = self.change(row,"pause")
            self.assertFalse(paused["active"])
            self.assertEqual(self.change(paused,"resume")["ends_at"],row["ends_at"])
            with self.assertRaises(p.HTTPException):
                self.change(row,"pause")
            with patch.object(p,"now",return_value=p.datetime.fromisoformat(row["ends_at"])):
                self.assertFalse(p.state(plan)["active"])

    @patch.object(p,"verify")
    def test_draft_and_stale(self, verify):
        draft=self.change(p.state("redbubble"),"save")
        self.assertEqual(p.public_offers(p.Response()),{})
        live=self.change(draft,"start")
        self.assertEqual(p.public_offers(p.Response())["redbubble"]["cents"],299)
        with self.assertRaises(p.HTTPException):
            p.validate("redbubble",draft["version"],None)
        self.change(live,"pause")
        with self.assertRaises(p.HTTPException):
            p.validate("redbubble",live["version"],None)

    def test_price(self):
        with self.assertRaises(p.HTTPException):
            p.verify("redbubble",900)
        body=p.payload("redbubble",299,"pri")
        self.assertEqual(body["discount"]["amount"],"600")
        self.assertFalse(body["discount"]["recur"])

    @patch.object(p,"validate",return_value={"cents":299})
    @patch.object(p,"request_paddle")
    def test_reuse(self,request,validate):
        user=SimpleNamespace(id="user",email="a@example.com")
        request.side_effect=[[dict(email=user.email,id="customer")],[],dict(id="txn",customer_id="customer",
            discount_id="disc",details={"totals":{"currency_code":"USD","grand_total":"299"}})]
        for intent in ("first","second"):
            self.assertEqual(p.checkout("redbubble","version",user,{"id":intent},"pri"),("txn",299,"first"))
        self.assertEqual(request.call_count,3)
