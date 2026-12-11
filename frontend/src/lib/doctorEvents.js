import { readConsent } from "./consent";

// Events deliberately have no listing payload.
export function track(event) {
  try {
    if (!readConsent()?.analytics || location.hostname !== "podpilot.space") return;
    if (typeof window.gtag === "function") window.gtag("event", event);
    else window.dataLayer?.push({ event });
  } catch { /* Analytics must never interrupt a review. */ }
}

export function recordDoctorSignup() {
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
