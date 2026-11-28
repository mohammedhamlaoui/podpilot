import assert from 'node:assert/strict';
import { applySubscriptionDeadline, hasActiveSubscription, entitlementDeadline } from '../src/lib/subscriptionAccess.js';
const end=Date.parse('2026-11-28T12:00:00Z');
const row={status:'past_due',has_subscription:true,has_active_subscription:true,past_due_grace_active:true,
 past_due_lock_after:'2026-11-28T17:30:00+05:30',redbubble:true,teepublic:true,ai_tokens:11000,extra_ai_tokens:11000};
assert.equal(entitlementDeadline(row),end);
assert.equal(applySubscriptionDeadline(row,end-1),row);
for (const now of [end,end+1]) {
 const value=applySubscriptionDeadline(row,now);
 assert.equal(value.past_due_grace_active,false);assert.equal(value.redbubble,false);assert.equal(value.teepublic,false);
 assert.equal(value.payment_recovery_required,true);assert.equal(value.ai_tokens,11000);assert.equal(value.extra_ai_tokens,11000);
}
assert.equal(hasActiveSubscription({status:'canceled',has_active_subscription:true}),false);
assert.equal(hasActiveSubscription({...row,past_due_lock_after:'2000-01-01T00:00:00Z'}),false);
assert.equal(hasActiveSubscription({status:'active',has_subscription:true,current_period_end:'2099-01-01T00:00:00Z'}),true);
console.log('PASS exact boundary, timezone offsets, stale cached flags, cancellation, recovery and preserved purchased credits');
