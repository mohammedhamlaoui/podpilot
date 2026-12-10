import unittest
import sys
import types
from unittest.mock import patch

from starlette.requests import Request

sys.modules.setdefault("app.services.supabase_service", types.ModuleType("supabase_service"))

from app.api import billing
from app.core.auth import AuthUser


class CheckoutTrialEnforcementTests(unittest.TestCase):
    def test_manipulated_frontend_cannot_force_trial_price(self):
        request = Request({
            "type": "http",
            "method": "POST",
            "path": "/api/billing/checkout",
            "headers": [(b"user-agent", b"Test Browser")],
            "client": ("203.0.113.10", 1234),
        })
        user = AuthUser(id="user-1", email="person@example.com", access_token="token")
        payload = billing.CheckoutRequest(plan_key="redbubble", billing_cycle="monthly")

        with (
            patch.object(billing.rate_limiter, "enforce_user_limit"),
            patch.object(billing.subscription_service, "get_user_subscription", return_value=None),
            patch.object(billing.subscription_service, "create_or_reuse_checkout_intent", return_value=({"id": "intent-1", "status": "opened"}, False)) as create_intent,
            patch.object(billing, "_verify_relaunch_subscription_price"),
            patch.object(billing.config, "PADDLE_REDBUBBLE_MONTHLY_PRICE_ID", "pri_paid"),
        ):
            result = billing.get_checkout_price_id(
                payload=payload,
                request=request,
                user=user,
                x_podpilot_device_id="device-a",
            )

        self.assertFalse(result["trial_eligible"])
        self.assertEqual(result["selected_price_id"], "pri_paid")
        self.assertEqual(result["display_cta"], "subscribe")
        self.assertEqual(create_intent.call_args.kwargs["selected_price_id"], "pri_paid")


    def test_promotion_creates_only_the_combined_annual_transaction(self):
        request = Request({"type": "http", "method": "POST", "headers": []})
        user = AuthUser(id="new-customer", email=None, access_token="token")
        config = {
            "PADDLE_COMBINED_PROMO_PRICE_ID": "pri_offer",
            "PADDLE_COMBINED_PROMO_DISCOUNT_ID": "dsc_offer",
            "PADDLE_COMBINED_PROMO_CODE": "PODPILOTYEAR",
        }
        starts_at = billing.datetime.now(billing.timezone.utc) - billing.timedelta(days=1)
        config["PADDLE_COMBINED_PROMO_STARTS_AT"] = starts_at.isoformat()
        client = types.SimpleNamespace(auth=types.SimpleNamespace(admin=types.SimpleNamespace(
            get_user_by_id=lambda user_id: types.SimpleNamespace(
                user=types.SimpleNamespace(created_at=starts_at + billing.timedelta(hours=1)),
            ),
        )))
        with (
            patch.multiple(billing.config, **config),
            patch.object(billing.supabase_service, "admin_client", return_value=client, create=True),
            patch.object(billing.rate_limiter, "enforce_user_limit"),
            patch.object(billing.subscription_service, "get_user_subscription", return_value=None),
            patch.object(billing.subscription_service, "get_user_subscription_history", return_value=[]),
            patch.object(billing.subscription_service, "create_or_reuse_checkout_intent", return_value=({"id": "intent-1"}, False)),
            patch.object(billing, "_create_combined_promo_transaction", return_value="txn_offer"),
        ):
            payload = billing.CheckoutRequest(plan_key="all-platforms", billing_cycle="annual", promo_code="PODPILOTYEAR")
            result = billing.get_checkout_price_id(payload, request, user, None)
            self.assertEqual(result["transaction_id"], "txn_offer")
            self.assertEqual(result["selected_price_id"], "pri_offer")
            payload.plan_key = "redbubble"
            with self.assertRaises(billing.HTTPException) as rejection:
                billing.get_checkout_price_id(payload, request, user, None)
            self.assertEqual(rejection.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
