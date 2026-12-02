export const CONSENT_KEY = "podpilot:cookie-consent";
export const CONSENT_VERSION = 1;
export const denied = { analytics: false, marketing: false, preferences: false };
export const consentSignals = (choice) => ({
  analytics_storage: choice.analytics ? "granted" : "denied",
  ad_storage: choice.marketing ? "granted" : "denied",
  ad_user_data: choice.marketing ? "granted" : "denied",
  ad_personalization: choice.marketing ? "granted" : "denied",
  personalization_storage: choice.preferences ? "granted" : "denied",
});

export function readConsent() {
  try {
    const saved = JSON.parse(localStorage.getItem(CONSENT_KEY));
    if (saved?.version === CONSENT_VERSION && Number.isFinite(Date.parse(saved.timestamp)) &&
        Object.keys(denied).every((key) => typeof saved[key] === "boolean")) return saved;
  } catch {}
  return null;
}

const measurementId = import.meta.env?.VITE_GOOGLE_MEASUREMENT_ID?.trim();
const validId = /^G-[A-Z0-9]+$/.test(measurementId || "");
let initialized = false;
let loaded = false;

export function initializeConsent() {
  if (initialized) return;
  initialized = true;
  window.dataLayer ||= [];
  window.gtag ||= function () { window.dataLayer.push(arguments); };
  window.gtag("consent", "default", consentSignals(denied));
  applyConsent(readConsent() || denied);
}

function applyConsent(choice) {
  window.gtag("consent", "update", consentSignals(choice));
  if (!validId) return;
  window[`ga-disable-${measurementId}`] = !choice.analytics;
  if (!choice.analytics || loaded) return;
  loaded = true;
  window.gtag("js", new Date());
  window.gtag("config", measurementId);
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.append(tag);
}

export function saveConsent(choice) {
  const record = { version: CONSENT_VERSION, timestamp: new Date().toISOString() };
  for (const key of Object.keys(denied)) record[key] = choice[key] === true;
  try { localStorage.setItem(CONSENT_KEY, JSON.stringify(record)); } catch {}
  applyConsent(record);
  if (!record.preferences) {
    try { localStorage.removeItem("rb-theme"); } catch {}
  }
  if (!record.marketing) {
    document.cookie = "podpilot_affiliate=; Max-Age=0; Path=/; SameSite=Lax";
    try {
      localStorage.removeItem("podpilot:affiliate-attribution");
      localStorage.removeItem("podpilot:affiliate-visitor");
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("podpilot:affiliate-click:")) sessionStorage.removeItem(key);
      }
    } catch {}
  }
  if (!record.analytics) {
    for (const entry of document.cookie.split(";")) {
      const name = entry.trim().split("=")[0];
      if (!/^_ga(?:_[A-Z0-9]+)?$/i.test(name)) continue;
      document.cookie = `${name}=; Max-Age=0; Path=/`;
      if (location.hostname === "podpilot.space" || location.hostname.endsWith(".podpilot.space")) {
        document.cookie = `${name}=; Max-Age=0; Path=/; Domain=podpilot.space`;
      }
    }
  }
  window.dispatchEvent(new CustomEvent("podpilot:consent-change", { detail: record }));
  return record;
}
