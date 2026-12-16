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
