import { readConsent, recordConversion } from "./consent.js";

// Events deliberately have no listing payload.
export function track(event) {
  try {
    if (!readConsent()?.analytics || location.hostname !== "podpilot.space") return;
    recordConversion(event);
  } catch { /* Analytics must never interrupt a review. */ }
}

// Verify the first observed batch against both marketplaces, including on a fresh browser.
export async function recordFirstImport(userId, rows, list) {
  try {
    if (!userId || !rows.length || !readConsent()?.analytics || location.hostname !== "podpilot.space") return;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
    const key = "podpilot:first-import:" + Array.from(new Uint8Array(digest)).join("-");
    if (localStorage.getItem(key)) return;
    const ids = new Set(rows.map(row => row.id).filter(Boolean));
    const { designs } = await list();
    if (!designs?.length || !readConsent()?.analytics || localStorage.getItem(key)) return;
    localStorage.setItem(key, "1");
    if (designs.every(row => ids.has(row.id))) track("first_design_import");
  } catch { /* Analytics cannot block a successful import. */ }
}

export function recordDoctorSignup() {
  track("sign_up");
  try {
    if (Number(sessionStorage.doctorSignup) > Date.now()) {
      sessionStorage.removeItem("doctorSignup");
      track("listing_signup_completed");
    }
  } catch { /* Storage is optional. */ }
}

export function pendingReview() {
  try {
    const entry = JSON.parse(sessionStorage.doctorDraft || "null");
    if (entry?.expires > Date.now()) return entry;
    sessionStorage.removeItem("doctorDraft");
  } catch { /* Storage is optional. */ }
  return null;
}
