const plans = { redbubble: "Redbubble", teepublic: "TeePublic", "all-platforms": "Redbubble + TeePublic" };
const signupKey = "pp:signup-checkout";
const googleKey = "pp:google-checkout";
// Read the callback indicator before Supabase removes its URL parameters.
const googleCallback = typeof window !== "undefined" && window.location.pathname === "/dashboard" &&
  (new URLSearchParams(window.location.hash.slice(1)).has("access_token") ||
   new URLSearchParams(window.location.search).has("code"));

// Only reconstruct local destinations. Billing validates all discount references.
export function readSelection(location = window.location) {
  const params = new URLSearchParams(location.search);
  const plan = params.get("plan")?.replace("all_platforms", "all-platforms");
  const billing = params.get("billing");
  if (!Object.hasOwn(plans, plan) || !["monthly", "annual"].includes(billing)) return null;
  const reward = new URLSearchParams(location.hash.slice(1)).get("reward");
  return {
    plan, billing,
    promo: params.get("promo"),
    intro: billing === "monthly" ? params.get("intro") : null,
    reward: billing === "monthly" ? reward : null,
  };
}

export function selectionLabel({ plan, billing }) {
  return plans[plan] + (billing === "monthly" ? " · Monthly" : " · Annual");
}

export function checkoutPath(path, selection) {
  if (!selection) return path;
  const { plan, billing, intro, reward, promo } = selection;
  const query = new URLSearchParams({ plan, billing });
  const ref = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ref");
  if (ref && /^\/(signup|login|checkout)$/.test(path) && /^[a-z0-9]{8,24}$/i.test(ref)) query.set("ref", ref);
  if (reward) return path + "?" + query + "#reward=" + encodeURIComponent(reward);
  if (intro) query.set("intro", intro);
  else if (promo) query.set("promo", promo);
  return path + "?" + query;
}

// A local hint for tab selection only. Never look up a visitor's account by email.
export function rememberSignIn() {
  try { window.localStorage.setItem("pp:has-signed-in", "1"); } catch { /* Optional hint. */ }
}

export function planDestination(signedIn, selection) {
  if (signedIn) return checkoutPath("/checkout", selection);
  let returning = false;
  try { returning = window.localStorage.getItem("pp:has-signed-in") === "1"; } catch { /* New visitor. */ }
  return checkoutPath(returning ? "/login" : "/signup", selection);
}

function store(storage, key, selection, userId) {
  try {
    if (!selection) return window[storage].removeItem(key);
    window[storage].setItem(key, JSON.stringify({
      path: checkoutPath("/checkout", selection), userId, until: Date.now() + 30 * 60 * 1000,
    }));
  } catch { /* Storage restrictions must not prevent authentication. */ }
}

function restore(storage, key, userId, consume = false) {
  try {
    const data = JSON.parse(window[storage].getItem(key));
    if (!data) return null;
    if (!(data.until > Date.now())) {
      window[storage].removeItem(key);
      return null;
    }
    if (data.userId !== userId) return null;
    if (consume) window[storage].removeItem(key);
    return readSelection(new URL(data.path, window.location.origin));
  } catch { return null; }
}

// The confirmation email can open in another tab in the same browser.
export function rememberSignup(userId, selection) {
  if (userId) store("localStorage", signupKey, selection, userId);
}
export function signupSelection(userId) {
  return restore("localStorage", signupKey, userId);
}
export function clearSignup(userId) {
  restore("localStorage", signupKey, userId, true);
}
export function rememberGoogle(selection) {
  store("sessionStorage", googleKey, selection);
}
export function takeGoogle() {
  const pending = restore("sessionStorage", googleKey, undefined, true);
  return googleCallback ? pending : null;
}
