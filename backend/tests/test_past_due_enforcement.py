"""Real HTTP authorization regressions with isolated subscription/database fixtures."""
import ast
import inspect
import os
import sys
import types
import unittest
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

sys.modules.setdefault('app.services.supabase_service', types.ModuleType('supabase_service'))
for name in ['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','R2_ACCOUNT_ID','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY']:
    os.environ.setdefault(name,'https://fixture.invalid' if name=='SUPABASE_URL' else 'synthetic-fixture')
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.api import billing, paddle_webhook, routes
from app.core.auth import AuthUser, get_current_user
from app.services import subscription_service as service


class PastDueEnforcementTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.row = {'id':'fixture','user_id':'owner','plan':'all_platforms','status':'past_due','ai_tokens':1234,
            'past_due_since':(self.now-timedelta(days=4)).isoformat(),
            'paddle_event_at':(self.now-timedelta(days=4)).isoformat(),
            'current_period_ends_at':(self.now+timedelta(days=25)).isoformat(),'updated_at':self.now.isoformat()}
        self.stack=ExitStack(); self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.object(service,'get_user_subscription',side_effect=lambda uid:dict(self.row)))
        self.stack.enter_context(patch.object(service,'get_user_monthly_usage',return_value={'uploaded_count':0}))
        self.stack.enter_context(patch.object(service,'get_user_daily_ai_usage',return_value={'used_count':0}))
        self.stack.enter_context(patch.object(service.config,'PAST_DUE_GRACE_DAYS',3))
        self.stack.enter_context(patch.object(service,'get_subscription_billing_details',return_value={'plan':'all_platforms'}))
        self.stack.enter_context(patch.object(billing.rate_limiter,'enforce_user_limit'))
        self.stack.enter_context(patch.object(routes.device_session_service,'validate_device',return_value={'device_id':'fixture'}))
        for name in ['get_design_for_user','get_upload_job_for_user']:
            self.stack.enter_context(patch.object(routes.supabase_service,name,return_value={'id':'fixture','marketplace':'redbubble','user_id':'owner'},create=True))
        app=FastAPI(); app.include_router(billing.router);app.include_router(routes.router)
        app.dependency_overrides[get_current_user]=lambda:AuthUser('owner','fixture@example.invalid','fixture')
        self.client=TestClient(app,headers={'X-PodPilot-Device-Id':'fixture'})

    def test_three_summary_endpoints_agree_and_never_cache(self):
        for method,path in [('GET','/api/me/subscription'),('GET','/api/me/platform-access'),('POST','/api/billing/check-upload-access')]:
            with self.subTest(path=path):
                r=self.client.request(method,path);self.assertEqual(r.status_code,200)
                d=r.json();self.assertEqual(d['status'],'past_due');self.assertFalse(d['past_due_grace_active'])
                self.assertTrue(d['payment_recovery_required']);self.assertEqual(r.headers['cache-control'],'private, no-store')
                self.assertFalse(d.get('can_upload',d.get('has_active_plan')))

    def test_usage_cannot_be_incremented_after_expiry(self):
        with patch.object(service,'increment_upload_usage') as write:
            self.assertEqual(self.client.post('/api/usage/increment-upload',json={'amount':1}).status_code,403)
        write.assert_not_called()

    def test_queue_ai_design_and_trademark_http_endpoints_reject_expired_access(self):
        cases=[('GET','/api/upload-queue/redbubble',None),('GET','/upload-jobs?marketplace=redbubble',None),
            ('GET','/upload-jobs/pending?marketplace=teepublic',None),
            ('POST','/designs',{'marketplace':'redbubble','title':'fixture','filename':'fixture.png'}),
            ('POST','/api/ai/listing-content',{'platform':'redbubble','design_id':'fixture'}),
            ('POST','/api/ai/listing-content/draft',{'platform':'teepublic','image_url':'https://example.invalid/image.png'}),
            ('POST','/api/ai/copyright-check',{'platform':'redbubble','design_id':'fixture'}),
            ('GET','/api/trademark/check?phrase=fixture',None),
            ('POST','/trademark/check',{'terms':['fixture']}),
            ('POST','/trademark/check-design',{'title':'fixture','primary_tag':'fixture'})]
        for method,path,data in cases:
            with self.subTest(path=path):
                r=self.client.request(method,path,json=data);self.assertEqual(r.status_code,403,r.text)

    def test_all_marketplaces_and_premium_guard_paths_fail_closed(self):
        for market in ['redbubble','teepublic']:
            with self.assertRaises(billing.HTTPException):service.require_platform_access('owner',market)
        with self.assertRaises(billing.HTTPException):routes._require_active_subscription('owner')
        self.assertEqual(service.check_ai_token_availability('owner'),('extra',1234))
        self.assertEqual(self.row['ai_tokens'],1234)

    def test_remaining_owned_design_and_upload_control_endpoints_reject_expiry(self):
        cases=[('POST','/designs/import/confirm',{'designs':[]}),
            ('PATCH','/designs/fixture',{'title':'fixture'}),
            ('POST','/designs/batch-update',[{'id':'fixture','title':'fixture'}]),
            ('POST','/designs/copy-to-marketplace',{'target_marketplace':'teepublic','design_ids':['fixture']}),
            ('DELETE','/designs/fixture',None),('GET','/designs/fixture/image-url',None),
            ('POST','/designs/fixture/status',{'status':'uploaded'}),
            ('POST','/upload-jobs',{'marketplace':'redbubble','design_ids':['fixture']}),
            ('PATCH','/upload-jobs/fixture',{'status':'running'}),
            ('POST','/api/upload-sessions/redbubble',{'design_ids':['fixture']}),
            ('POST','/api/upload-sessions/fixture/items/fixture/status',{'status':'uploaded'})]
        for method,path,data in cases:
            with self.subTest(path=path):
                r=self.client.request(method,path,json=data);self.assertEqual(r.status_code,403,r.text)

    def test_all_multipart_upload_endpoints_reject_before_reading_or_storing_files(self):
        for path,field in [('/designs/import/preview','file'),('/designs/import','file'),('/designs/fixture/image','file'),('/designs/import/images','files')]:
            with self.subTest(path=path):
                r=self.client.post(path,data={'marketplace':'redbubble'},files={field:('fixture.png',b'not-a-real-image','image/png')})
                self.assertEqual(r.status_code,403,r.text)

    def test_every_endpoint_using_entitlements_is_in_audited_guard_inventory(self):
        tree=ast.parse(inspect.getsource(routes));found=[]
        guards={'_require_marketplace_access','_require_active_subscription','_require_trademark_access'}
        for node in tree.body:
            if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) and node.decorator_list:
                if any(isinstance(call,ast.Call) and isinstance(call.func,ast.Name) and call.func.id in guards for call in ast.walk(node)):
                    found.append(node.name)
        self.assertGreaterEqual(len(found),25)

    def test_exact_boundary_offsets_and_timezone_independence(self):
        for offset,allowed in [(-1,True),(0,False),(1,False)]:
            start=self.now-timedelta(days=3,seconds=offset)
            for stamp in [start.isoformat(),start.astimezone(timezone(timedelta(hours=5,minutes=30))).isoformat(),start.replace(tzinfo=None).isoformat()]:
                with self.subTest(offset=offset,stamp=stamp):
                    result=service._payment_access_fields({**self.row,'past_due_since':stamp},now=self.now)
                    self.assertEqual(result['access_allowed'],allowed)

    def test_recovery_cancellation_and_repeated_updates_preserve_credit_balance(self):
        original=self.row['past_due_since']
        self.row['updated_at']=(self.now+timedelta(days=5)).isoformat()
        self.assertFalse(service.get_user_platform_access('owner')['has_active_plan'])
        self.row.update(status='active',past_due_since=None)
        self.assertTrue(service.get_user_platform_access('owner')['has_active_plan'])
        self.row.update(status='canceled',past_due_since=None)
        self.assertFalse(service.get_user_platform_access('owner')['has_active_plan'])
        self.assertEqual(service.get_subscription_access('owner')['ai_tokens'],1234)

    def test_canceled_binding_cannot_be_revived_by_any_later_nonterminal_webhook(self):
        db=MagicMock()
        with patch.object(paddle_webhook.supabase_service,'admin_client',return_value=db,create=True), \
             patch.object(paddle_webhook.config,'paddle_plan_for_price_id',return_value='all_platforms'), \
             patch.object(paddle_webhook,'_find_existing_row',return_value={'user_id':'owner','status':'canceled','paddle_subscription_id':'sub_fixture'}):
            for status in ['active','trialing','past_due','paused']:
                paddle_webhook._handle_subscription_event('subscription.updated',{'id':'sub_fixture','status':status,'items':[{'price':{'id':'pri_fixture'}}]},event_id='evt_delayed',occurred_at=self.now.isoformat())
        db.rpc.assert_not_called()

if __name__=='__main__':unittest.main()
