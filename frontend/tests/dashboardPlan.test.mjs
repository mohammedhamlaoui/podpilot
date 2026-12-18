import { dashboardPlanAction as action } from "../src/lib/dashboardPlanAction.js";
import assert from "node:assert/strict";
const plan = {status:"active", has_active_subscription:true, plan:"all_platforms", billing_cycle:"monthly"};
assert.equal(action({ status:"inactive", has_subscription:false }).label, "Upgrade");
assert.equal(action({ status:"canceled" }).label, "Renew Plan");
for (const name of ["redbubble", "teepublic"]) {
  assert.equal(action({...plan, plan:name}).href, "/pricing?billing=monthly#all-platforms");
}
assert.equal(action(plan).label, "Go Annual");
assert.equal(action({...plan, billing_cycle:"annual"}).label, "My Plan");
assert.equal(action({...plan, status:"past_due"}).href, "/billing");
assert.equal(action({...plan, cancel_at_period_end:true}).href, "/billing");
