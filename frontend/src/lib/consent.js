import { blogPosts } from "../content/blogPosts.js";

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

const containerId = "GTM-W4QX4FSM";
const measurementId = "G-J7SCQ1GS9H";
const publicPaths = new Set([...blogPosts.map(post => "/blog/" + post.slug), "/", "/listing-doctor", "/pricing", "/blog", "/help", "/contact",
  "/affiliate-program", "/redbubble-automation-tool", "/teepublic-automation-tool",
  "/ai-listing-generator", "/chrome-extension", "/redbubble-upload-automation", "/teepublic-upload-automation"]);

const entryPath = typeof location === "undefined" ? "" : location.pathname.replace(/\/$/, "") || "/";
let entryRecorded = false;

// Only allow known search origins. Never forward a query, referrer path or click ID.
function searchOrigin() {
  try {
    const url = new URL(document.referrer);
    if (/[?&](gclid|msclkid|wbraid|gbraid|utm_medium=(cpc|ppc|paid[^&]*))([=&]|$)/i.test(location.search)) return "";
    if (/^(www\.)?(google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})|bing\.com|duckduckgo\.com|search\.yahoo\.com|search\.brave\.com|ecosia\.org)$/.test(url.hostname))
      return "https://" + url.hostname + "/";
  } catch { /* No external referrer. */ }
  return "";
}

export function recordConversion(event) {
  if (!analyticsAllowed) return;
  if (!loading) {
    window.gtag("set", {page_location: "https://podpilot.space/", page_title: "PodPilot", page_referrer: ""});
    loadContainer();
  }
  window.gtag("event", event, {
    send_to: measurementId,
    page_location: "https://podpilot.space" + (lastPage || "/"),
    page_title: lastPage || "PodPilot",
    page_referrer: "",
  });
}
let initialized = false;
let loading = false;
let analyticsAllowed = false;
let lastPage = "";

function trackPage() {
  if (!analyticsAllowed) return;
  const path = location.pathname.replace(/\/$/, "") || "/";
  const page = publicPaths.has(path) ? path : "";
  if (page === lastPage) return;
  lastPage = page;
  if (!page) return;
  const origin = !entryRecorded && page === entryPath ? searchOrigin() : "";
  entryRecorded = true;
  const pageFields = {
    page_location: `https://podpilot.space${page}`,
    page_title: page === "/" ? "PodPilot home" : page.slice(1).replaceAll("-", " "),
    page_referrer: origin,
  };
  window.gtag("set", pageFields);
  if (!loading) loadContainer();
  window.gtag("event", "page_view", { ...pageFields, send_to: measurementId });
  if (origin) window.gtag("event", "organic_visit", { ...pageFields, send_to: measurementId });
}

export function initializeConsent() {
  if (initialized) return;
  initialized = true;
  window.dataLayer ||= [];
  window.gtag ||= function () { window.dataLayer.push(arguments); };
  window.gtag("consent", "default", consentSignals(denied));
  applyConsent(readConsent() || denied);
  for (const method of ["pushState", "replaceState"]) {
    const original = window.history[method];
    window.history[method] = function (...args) {
      const result = original.apply(this, args);
      trackPage();
      return result;
    };
  }
  window.addEventListener("popstate", trackPage);
}

function applyConsent(choice) {
  analyticsAllowed = choice.analytics === true && location.hostname === "podpilot.space";
  window[`ga-disable-${measurementId}`] = !analyticsAllowed;
  window.gtag("consent", "update", consentSignals(choice));
  if (!analyticsAllowed) {
    lastPage = "";
    return;
  }
  trackPage();
}

function loadContainer() {
  loading = true;
  window.gtag("set", {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_expires: 15552000,
  });
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = `https://www.googletagmanager.com/gtm.js?id=${containerId}`;
  tag.onerror = () => { loading = false; lastPage = ""; tag.remove(); };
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
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("podpilot:first-import:")) localStorage.removeItem(key);
      }
    } catch { /* Storage may be disabled. */ }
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
