import tempfile, os
import unittest
from unittest.mock import patch, MagicMock
from types import SimpleNamespace
from uuid import uuid4
from datetime import timedelta
from app.api import recovery as r


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.row = dict(user_id="a", email="owner@example.com", reward=str(uuid4()),
                        percent=50, intent=str(uuid4()), transaction_id=None, step=1,
                        unsubscribe_id=str(uuid4()), pending=None,
                        consent_at=(r.now()-timedelta(hours=25)).isoformat())
        self.user = SimpleNamespace(id="a", email=self.row["email"], email_confirmed_at="yes")
        self.db = MagicMock()
        self.db.auth.admin.get_user_by_id.return_value.user = self.user
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, RECOVERY_API_URL="https://example.com", RECOVERY_FROM="test@example.com", RECOVERY_DB=os.path.join(temp.name,"test.db"))
        env.start()
        self.addCleanup(env.stop)
        r.migrate()
        r.migrate()
        r.sql("INSERT INTO campaigns ("+",".join(self.row)+") VALUES ("+",".join("?" for _ in self.row)+")", *self.row.values())
        for name, value in (("admin_client",self.db),
                            ("eligible",dict(plan_key="teepublic",selected_price_id="pri_test"))):
            p = patch.object(r,name,return_value=value)
            setattr(self,name,p.start())
            self.addCleanup(p.stop)

    def claim(self):
        return r.redeem(self.user,self.row["reward"],"teepublic","pri_test")

    def test_account_filter(self):
        self.user.id = "b"
        with self.assertRaises(r.HTTPException):
            self.claim()

    def test_changed_email(self):
        self.user.email = "other@example.com"
        with self.assertRaises(r.HTTPException):
            self.claim()

    @patch.object(r.httpx,"Client")
    def test_personal_transaction(self,client):
        paddle = client.return_value.__enter__.return_value
        paddle.post.return_value.status_code = 201
        paddle.get.return_value.raise_for_status.return_value.json.side_effect = [
            {"data":[dict(id="ctm_test",email=self.user.email)]},{"data":[]}]
        paddle.post.return_value.raise_for_status.return_value.json.return_value = {"data":{"id":"txn_test"}}
        self.assertEqual(self.claim()["transaction_id"],"txn_test")
        body = paddle.post.call_args.kwargs["json"]
        self.assertFalse(body["discount"]["recur"])
        self.assertEqual(body["customer_id"],"ctm_test")
        self.assertEqual(body["custom_data"]["user_id"],"a")
        self.assertEqual(r.sql("SELECT transaction_id FROM campaigns")[0]["transaction_id"],"txn_test")
        self.claim()
        paddle.post.assert_called_once()

    @patch.object(r.httpx,"post")
    def test_paid(self,post):
        self.eligible.return_value = None
        r.deliver(self.row,r.DEFAULT)
        post.assert_not_called()

    @patch.object(r.httpx,"post")
    def test_early(self,post):
        self.row["consent_at"]=r.now().isoformat()
        r.deliver(self.row,r.DEFAULT)
        post.assert_not_called()

    @patch.dict(r.os.environ,RESEND_API_KEY="test",RECOVERY_FROM="test@example.com",RECOVERY_API_URL="https://example.com")
    @patch.object(r.httpx,"post")
    def test_send(self,post):
        r.deliver(self.row,r.DEFAULT)
        body=post.call_args.kwargs["json"]
        self.assertEqual(body["reply_to"],"support@podpilot.space")
        self.assertIn("mailto:support@podpilot.space",body["html"])
        self.assertIn("#reward=",body["html"])
        self.assertIn("podpilot-logo-full.png",body["html"])
        self.assertIn("50%",body["text"])
        self.assertIn(self.row["unsubscribe_id"],body["headers"]["List-Unsubscribe"])
        self.assertEqual(body["to"],[self.user.email])
        self.assertIn("Idempotency-Key",post.call_args.kwargs["headers"])

    def test_html(self):
        letter=r.DEFAULT.letters[0].model_copy(update={"body":"<script>"})
        self.assertIn("&lt;script&gt;",r.render(letter,"teepublic","#","#")["html"])

    def test_disabled(self):
        self.assertFalse(r.settings().enabled)
        r.save(r.DEFAULT, None)
        self.assertFalse(r.settings().enabled)

    @patch.object(r.httpx,"post")
    def test_unsubscribe(self,post):
        r.stop(self.row["unsubscribe_id"])
        r.deliver(self.row,r.DEFAULT)
        post.assert_not_called()

    def test_mobile_email(self):
        for plan in r.PLANS:
            for letter in r.DEFAULT.letters:
                message = r.render(letter, plan, "https://example.com/claim", "https://example.com/stop")
                self.assertLessEqual(len(message["subject"]), 60)
                self.assertIn('width="36" height="36"', message["html"])
                self.assertEqual(message["html"].count("https://example.com/claim"), 1)
                self.assertNotIn("{discount}", str(message))
                if letter.percent:
                    self.assertIn(str(letter.percent)+"%", message["subject"])
                    self.assertIn("Renews monthly", message["text"])
                else:
                    self.assertNotIn("% off", message["text"])

    def direct(self, code=200, **changes):
        args=dict(user_id=self.user.id,email=self.user.email,plan="teepublic",percent=65,
                  consent=True,request_id=uuid4())
        args.update(changes)
        data=r.SendOffer(**args)
        cfg=r.DEFAULT.model_copy(update={"address":"Test address"})
        with patch.object(r,"settings",return_value=cfg), patch.object(r,"ready",return_value=True), \
             patch.object(r,"first_month",return_value=True), \
             patch("app.api.billing._verify_relaunch_subscription_price"), \
             patch("app.services.subscription_service.create_or_reuse_checkout_intent",return_value=({"id":str(uuid4())},False)), \
             patch.object(r.httpx,"post") as post:
            self.outbound=post
            post.return_value.is_success=code==200
            post.return_value.status_code=code
            post.return_value.json.return_value={"id":"email-test"}
            return r.send_offer(data,SimpleNamespace(user_id="owner"))

    def test_manual_send_and_replay(self):
        self.user.id=str(uuid4())
        request_id=uuid4()
        self.assertEqual(self.direct(request_id=request_id)["status"],"accepted")
        payload=self.outbound.call_args.kwargs["json"]
        self.assertEqual(payload["to"],[self.user.email])
        row=r.sql("SELECT * FROM campaigns WHERE user_id=?",self.user.id)[0]
        self.assertIn("#reward="+row["reward"],payload["html"])
        self.assertEqual(row["percent"],65)
        self.assertIsNone(row["next_at"])
        with self.assertRaises(r.HTTPException):
            self.direct(request_id=request_id)
        self.outbound.assert_not_called()
        r.stop(row["unsubscribe_id"])
        with self.assertRaises(r.HTTPException):
            self.direct()
        self.outbound.assert_not_called()

    def test_manual_refusal(self):
        self.user.id=str(uuid4())
        for fields in ({"consent":False},{"email":"wrong@example.com"}):
            with self.assertRaises(r.HTTPException):
                self.direct(**fields)
            self.outbound.assert_not_called()
        with self.assertRaises(r.HTTPException):
            self.direct(422)
        self.assertFalse(r.sql("SELECT 1 FROM campaigns WHERE user_id=?",self.user.id))
        self.assertEqual(r.offer_history(None)["items"][0]["status"],"rejected")

    def test_manual_replacement_and_rollback(self):
        self.user.id=str(uuid4())
        r.sql("UPDATE campaigns SET user_id=?",self.user.id)
        with self.assertRaises(r.HTTPException):
            self.direct(422)
        self.assertEqual(r.sql("SELECT reward FROM campaigns")[0]["reward"],self.row["reward"])
        self.direct()
        self.assertNotEqual(r.sql("SELECT reward FROM campaigns")[0]["reward"],self.row["reward"])
        self.assertEqual(r.sql("SELECT unsubscribe_id FROM campaigns")[0]["unsubscribe_id"],self.row["unsubscribe_id"])
