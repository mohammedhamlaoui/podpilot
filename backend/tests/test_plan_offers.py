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

    def test_owner_codes(self):
        from app.services import affiliate_links as links
        from pathlib import Path
        with patch.object(links,"DB",Path(os.environ["RECOVERY_DB"]).with_name("links.db")):
            links.migrate()
            links.add_promo("SALE27",27)
            self.assertRaises(p.HTTPException, links.add_promo, "SALE27", 20)
            links.promo_sql("UPDATE owner_promos SET active=0")
            self.assertFalse(links.promo_sql("SELECT percent FROM owner_promos WHERE active=1"))
            links.create_external("Ahmed","ahmed","/pricing")
            code=links.resolve("ahmed").split("ref=")[1]
            self.assertEqual(links.referral_label(code),"Ahmed")
            with patch.object(links.affiliate_service,"get_attached_referral",return_value=None), patch.object(links.affiliate_service,"_client") as db:
                db.return_value.auth.admin.get_user_by_id.return_value.user.created_at=p.now()
                self.assertTrue(links.attach(code,"new",p.now()-p.timedelta(minutes=1))["attributed"])
                self.assertFalse(links.attach(code,"old",p.now()+p.timedelta(minutes=1))["attributed"])
            self.assertEqual(links.promo_sql("SELECT count(*) AS n FROM partner_visits")[0]["n"],0)

    @patch.object(p,"admin_client")
    @patch.object(p,"request_paddle")
    def test_percentage_first_payment(self, request, admin):
        user=SimpleNamespace(id="abc",email="user@example.com",email_confirmed_at=True)
        admin.return_value.auth.admin.get_user_by_id.return_value.user=user
        txn=dict(id="txn",customer_id="c",discount_id="d",details={"totals":{"currency_code":"USD","subtotal":"899","discount":"180"}})
        request.side_effect=[[dict(id="c",email=user.email)],[],txn]
        self.assertEqual(p.code_checkout(user,"redbubble","monthly","price",{"id":"i"},20,"SALE20"),"txn")
        discount=request.call_args.kwargs["json"]["discount"]
        self.assertEqual(discount["amount"],"20")
        self.assertFalse(discount["recur"])

    def test_block_stacking(self):
        from app.api import billing as b
        with patch.object(b,"_require_checkout_enabled"), patch.object(b.rate_limiter,"enforce_user_limit"), patch.object(b.subscription_service,"get_user_subscription",return_value=None):
            for offer in [{"intro":"v1"},{"reward":"reward"}]:
                body=b.CheckoutRequest(plan_key="redbubble",billing_cycle="monthly",promo_code="SALE20",**offer)
                with self.assertRaises(p.HTTPException):
                    b.get_checkout_price_id(body,None,SimpleNamespace(id="test"))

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
