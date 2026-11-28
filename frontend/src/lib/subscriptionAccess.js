export const PREMIUM_LOCK_MESSAGE = "Choose a plan to use this feature";
export const DEBUG_SUBSCRIPTION = false;

export function entitlementDeadline(summary) {
  const status = String(summary?.status || summary?.subscription_status || "").toLowerCase();
  const value = status === "past_due" ? summary?.past_due_lock_after
    : ["active", "trialing"].includes(status) ? (summary?.current_period_ends_at || summary?.current_period_end) : null;
  return value ? Date.parse(value) : NaN;
}

export function applySubscriptionDeadline(summary, now = Date.now()) {
  if (!summary || !Number.isFinite(entitlementDeadline(summary)) || now < entitlementDeadline(summary)) return summary;
  const pastDue = String(summary.status || summary.subscription_status).toLowerCase() === "past_due";
  return { ...summary, has_active_subscription: false, has_active_plan: false, can_upload: false,
    trial_active: false, past_due_grace_active: false, redbubble: false, teepublic: false, platform_access: [],
    daily_ai_tokens: 0, daily_ai_tokens_limit: 0, daily_ai_tokens_remaining: 0,
    ...(pastDue ? { payment_recovery_required: true } : {}) };
}

export function debugSubscriptionLog(message, payload) {
  if (!DEBUG_SUBSCRIPTION) return;
  if (payload === undefined) {
    // eslint-disable-next-line no-console
    console.debug(`[SUB] ${message}`);
    return;
  }
  // eslint-disable-next-line no-console
  console.debug(`[SUB] ${message}`, payload);
}

export function hasActiveSubscription(summary) {
  if (!summary) return false;
  summary = applySubscriptionDeadline(summary);
  if (["canceled", "cancelled", "inactive", "paused"].includes(String(summary.status).toLowerCase())) return false;
  if (summary.has_active_subscription === true) return true;
  if (summary.past_due_grace_active === true) return true;
  const status = String(summary.status || "").toLowerCase();
  const periodEnd = summary.current_period_end || summary.current_period_ends_at;
  if (summary.has_subscription !== true || !["active", "trialing"].includes(status)) return false;
  if (!periodEnd) return false;
  const end = Date.parse(periodEnd);
  return Number.isFinite(end) && end > Date.now();
}

export function isTrialActive(summary) {
  if (!summary) return false;
  summary = applySubscriptionDeadline(summary);
  if (summary.trial_active === true) return true;
  const status = String(summary.status || "").toLowerCase();
  if (status !== "trialing") return false;
  const trialEnd = summary.trial_ends_at;
  if (!trialEnd) return true;
  const end = Date.parse(trialEnd);
  return !Number.isFinite(end) || end > Date.now();
}

export function getSubscriptionFlags(summary, subscriptionLoaded = false) {
  const loaded = subscriptionLoaded === true;
  const active = loaded ? hasActiveSubscription(summary) : false;
  const trial = loaded ? isTrialActive(summary) : false;
  return {
    hasActiveSubscription: active,
    trialActive: trial,
    isWorkspaceLocked: loaded && !active && !trial,
  };
}

export function isWorkspaceLocked(summary, subscriptionLoaded = false) {
  return getSubscriptionFlags(summary, subscriptionLoaded).isWorkspaceLocked;
}

export function getPricingUrl() {
  if (typeof window === "undefined") return "/pricing";
  const isLocal = window.location.hostname.includes("localhost") ||
    window.location.hostname.includes("127.0.0.1");
  return isLocal ? `${window.location.origin}/pricing` : "https://podpilot.space/pricing";
}

export function openPricing() {
  if (typeof window === "undefined") return;
  window.location.href = getPricingUrl();
}

export function lockedActionProps(isLocked, onLockedAction = openPricing) {
  if (!isLocked) return {};
  return {
    "aria-disabled": "true",
    title: PREMIUM_LOCK_MESSAGE,
    onClick: (event) => {
      event.preventDefault();
      event.stopPropagation();
      onLockedAction();
    },
  };
}
