import { hasActiveSubscription } from "./subscriptionAccess.js";

const manage = { label: "My Plan", tone: "gold", href: "/billing" };
const pricing = { label: "Upgrade", tone: "upgrade", href: "/pricing" };

export function dashboardPlanAction(summary) {
  if (!summary || summary.degraded || summary.subscription_loaded === false) return manage;
  const status = String(summary.status || summary.subscription_status || "").toLowerCase();
  if (summary.is_past_due || summary.payment_recovery_required || ["paused", "past_due"].includes(status)) return manage;
  if (!hasActiveSubscription(summary)) {
    const ended = ["expired", "canceled", "cancelled"].includes(status) || summary.has_subscription === true;
    return ended ? { label: "Renew Plan", tone: "renew", href: "/pricing" } : pricing;
  }
  if (summary.cancel_at_period_end) return manage;
  const plan = String(summary.plan || "").toLowerCase().replace("-", "_");
  const cycle = String(summary.billing_cycle || summary.billingCycle || "").toLowerCase();
  if (plan === "redbubble" || plan === "teepublic") {
    const interval = ["annual", "yearly"].includes(cycle) ? "annual" : "monthly";
    return { ...pricing, href: "/pricing?billing=" + interval + "#all-platforms" };
  }
  if (plan === "all_platforms" && cycle === "monthly") {
    return { label: "Go Annual", tone: "annual", href: "/pricing?billing=annual#all-platforms" };
  }
  return manage;
}
