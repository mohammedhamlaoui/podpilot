import ToolGuide from "./components/ToolGuide";
import { guidePaths } from "./content/toolGuides";
import { rememberSignIn, readSelection, checkoutPath, takeGoogle, signupSelection, clearSignup } from "./lib/checkoutReturn";
import ThemeToggle, { SiteTheme } from "./components/ThemeToggle";
import { recordFirstImport } from "./lib/doctorEvents";
import { readConsent } from "./lib/consent";
import { useCallback, useEffect, useRef, useState } from "react";
import DoctorHistory from "./components/DoctorHistory";
import { PanelsTopLeft, HeartPulse, WalletCards, Link2, MonitorPlay } from "lucide-react";
import WorkspaceLoading from "./components/WorkspaceLoading";
import AccountAccessGate from "./auth/AccountAccessGate";
import { useAuth } from "./auth/AuthContext";
import Dashboard from "./components/Dashboard";
import TutorialsPage from "./components/TutorialsPage";
import DesignManager from "./components/DesignManager";
import TeePublicDesignManager from "./components/TeePublicDesignManager";
import TeePublicEditor from "./components/TeePublicEditor";
import BillingSubscriptionsPage from "./components/BillingSubscriptionsPage";
import AffiliatePage from "./components/AffiliatePage";
import AdminAffiliatePage from "./components/AdminAffiliatePage";
import Icon from "./components/Icon";
import ImageGrid from "./components/ImageGrid";
import ImportDesigns from "./components/ImportDesigns";
import TeePublicImport from "./components/TeePublicImport";
import LoginPage from "./components/LoginPage";
import LandingPage from "./components/LandingPage";
import ListingDoctor from "./components/ListingDoctor";
import PodTrends from "./components/PodTrends";
import { TrendingUp as TrendsIcon } from "lucide-react";
import PricingPage from "./components/PricingPage";
import CheckoutPage from "./components/CheckoutPage";
import ComparisonPage from "./components/ComparisonPage";
import RedbubbleAutomationToolPage from "./components/RedbubbleAutomationToolPage";
import TeePublicAutomationToolPage from "./components/TeePublicAutomationToolPage";
import AffiliateProgramPage from "./components/AffiliateProgramPage";
import BlogPage from "./components/BlogPage";
import ContactPage from "./components/ContactPage";
import PrivacyPolicyPage from "./components/PrivacyPolicyPage";
import FounderPage from "./components/FounderPage";
import TermsOfServicePage from "./components/TermsOfServicePage";
import RefundPolicyPage from "./components/RefundPolicyPage";
import HelpCenterPage from "./components/HelpCenterPage";
import SecurityPage from "./components/SecurityPage";
import ProfilePage from "./components/ProfilePage";
import ResetPasswordPage from "./components/ResetPasswordPage";
import EmailConfirmedPage from "./components/EmailConfirmedPage";
import ExtensionAuthSuccess from "./components/ExtensionAuthSuccess";
import NotFoundPage from "./components/NotFoundPage";
import ThankYouPage from "./components/ThankYouPage";
import PreviewModeBanner from "./components/PreviewModeBanner";
import PaymentRecoveryBanner from "./components/PaymentRecoveryBanner";
import DesignRetentionNotice, {
  acknowledgeDesignRetentionNotice,
} from "./components/DesignRetentionNotice";
import UnsavedChangesModal from "./components/UnsavedChangesModal";
import { EXTENSION_ID, sendPodPilotExtensionMessage } from "./config";
import { mergeUploadStatuses } from "./utils/uploadStatusSync.mjs";
import { AUTH_MESSAGES, supabase } from "./lib/supabaseClient";
import {
  getMyPlatformAccess,
  getMySubscription,
  createBillingPortalSession,
  switchDevice,
  listDesigns,
  getDesign,
  updateDesignStatus,
} from "./api/client";
import { debugSubscriptionLog, getSubscriptionFlags, openPricing, entitlementDeadline, applySubscriptionDeadline } from "./lib/subscriptionAccess";
import {
  DEVICE_SWITCH_MESSAGE,
  getDeviceId,
  notifyDeviceReady,
  checkLocalDevice,
  parseDeviceError,
} from "./lib/deviceSession";
import {
  clearDesignCacheForUser,
  DESIGN_CACHE_TTL_MS,
  getCachedDesigns,
  invalidateDesignCache,
  isCacheFresh,
  mergeCachedDesigns,
  prependCachedDesigns,
  setCachedDesigns,
} from "./lib/designCache";

function deriveImagesFromDesigns(designs) {
  return (designs || [])
    .filter((d) => d.image_url || d.image_r2_key)
    .map((d) => ({
      id: `design-${d.id}`,
      name: d.filename,
      size: 0,
      previewUrl: d.cdn_image_url || d.image_url || "",
      previewDataUrl: "",
      matched: true,
      storedName: d.filename,
      imagePath: d.image_r2_key || "",
      imageUrl: d.cdn_image_url || d.image_url || "",
      thumbnail_r2_key: d.thumbnail_r2_key || "",
      thumbnailUrl: d.cdn_image_url || d.thumbnail_url || d.image_url || "",
    }));
}

function normalizeDesignForExtension(design) {
  return {
    id: design.id,
    filename: design.filename,
    image_url: design.image_url || "",
    cdn_image_url: design.cdn_image_url || "",
    image_r2_key: design.image_r2_key || "",
    image_path: design.image_r2_key || "",
    thumbnail_url: design.thumbnail_url || "",
    thumbnail_r2_key: design.thumbnail_r2_key || "",
    title: design.title,
    description: design.description,
    main_tag: design.main_tag || design.primary_tag || "",
    primary_tag: design.primary_tag || design.main_tag || "",
    supporting_tags: design.supporting_tags,
    copy_link: design.copy_link,
    marketplace: design.marketplace || "redbubble",
  };
}

function syncDesignsToExtension(designs, session) {
  if (!EXTENSION_ID.trim() || !window.chrome?.runtime?.sendMessage) return;
  const message = {
    action: "save_designs",
    device_id: getDeviceId(),
    designs: (designs || []).map(normalizeDesignForExtension),
  };
  if (session?.access_token) {
    message.access_token = session.access_token;
    message.refresh_token = session.refresh_token;
    message.expires_at = session.expires_at;
    message.user = session.user;
  }
  void sendPodPilotExtensionMessage(message).catch((error) => {
    console.warn("Extension sync skipped:", error?.message || error);
  });
}

// ── Sidebar ─────────────────────────────────────────────────────────────────
// MerchGhost-style: slim icon rail by default, expands on hover with labels.

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", iconComponent: PanelsTopLeft },
  { id: "doctor", label: "Listing Doctor", iconComponent: HeartPulse },
  { id: "trends", label: "POD Trends", iconComponent: TrendsIcon },
  { id: "redbubble", label: "Redbubble Upload", icon: "redbubble" },
  { id: "teepublic", label: "TeePublic Upload", icon: "teepublic" },
  { id: "tutorials", label: "Tutorials", iconComponent: MonitorPlay },
  { id: "billing", label: "Billing & Subscriptions", iconComponent: WalletCards },
  { id: "affiliate", label: "Affiliate Program", iconComponent: Link2 },
];

const DEFAULT_PLATFORM_ACCESS = {
  has_active_plan: false,
  plan: null,
  redbubble: false,
  teepublic: false,
};

function normalizePlatformAccess(access) {
  return {
    has_active_plan: Boolean(access?.has_active_plan),
    plan: access?.plan || null,
    redbubble: Boolean(access?.redbubble),
    teepublic: Boolean(access?.teepublic),
    status: access?.status || access?.subscription_status || "inactive",
    subscription_status: access?.subscription_status || access?.status || "inactive",
    payment_status: access?.payment_status || access?.status || "inactive",
    is_past_due: access?.is_past_due === true,
    past_due_grace_active: access?.past_due_grace_active === true,
    past_due_grace_days: Number(access?.past_due_grace_days ?? 3),
    past_due_lock_after: access?.past_due_lock_after || null,
    payment_recovery_required: access?.payment_recovery_required === true,
    payment_recovery_message: access?.payment_recovery_message || null,
  };
}

function isPlatformRoute(route) {
  return route === "redbubble" || route === "teepublic";
}

function canAccessRoute(route, platformAccess) {
  if (!isPlatformRoute(route)) return true;
  return Boolean(platformAccess?.[route]);
}

function Sidebar({ activeRoute, onNavigate, platformAccess }) {
  return (
    <aside className="pp-sidebar" aria-label="Main navigation">
      <div className="pp-sidebar-top">
        <a className="pp-sidebar-brand" href="/" aria-label="PodPilot website home">
          <img src="/brand/podpilot-logo.svg" alt="" className="pp-sidebar-logo" />
          <span className="pp-sidebar-label pp-sidebar-brand-text">PodPilot</span>
        </a>

        <nav className="pp-sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const locked = isPlatformRoute(item.id) && !canAccessRoute(item.id, platformAccess);
            const ItemIcon = item.iconComponent;
            const tooltip = locked
              ? `${item.label} preview mode. Choose a plan to use this feature.`
              : item.label;
            return (
              <button
                key={item.id}
                type="button"
                className={`pp-sidebar-btn${activeRoute === item.id ? " pp-sidebar-btn-active" : ""}${locked ? " pp-sidebar-btn-locked" : ""}`}
                onClick={() => {
                  onNavigate(item.id);
                }}
                data-tooltip={tooltip}
                aria-label={tooltip}
                aria-current={activeRoute === item.id ? "page" : undefined}
                aria-disabled={locked || undefined}
              >
                {ItemIcon ? <ItemIcon className="ui-icon" strokeWidth={1.85} aria-hidden="true" /> : <Icon name={item.icon} />}
                {locked && <Icon name="lock" className="pp-sidebar-lock-icon" />}
                <span className="pp-sidebar-label">{item.label}</span>
              </button>
            );
          })}

        </nav>
      </div>

    </aside>
  );
}

// ── Main App ────────────────────────────────────────────────────────────────

const VALID_ROUTES = ["doctor", "trends", "tutorials", "dashboard", "redbubble", "teepublic", "billing", "affiliate", "profile", "admin", "admin-affiliates"];
const VALID_TABS = ["designs", "import"];
const SUBSCRIPTION_POLL_INTERVAL_MS = 30000;
const SUBSCRIPTION_POLL_ATTEMPTS = 2;
const CHECKOUT_QUERY_KEY = "checkout";
const CHECKOUT_QUERY_VALUE = "success";
const DESIGN_MARKETPLACES = ["redbubble", "teepublic"];
const EDITOR_INDEX_KEYS = {
  redbubble: "podpilot:redbubble:selectedDesignIndex",
  teepublic: "podpilot:teepublic:selectedDesignIndex",
};
const EDITOR_DESIGN_ID_KEYS = {
  redbubble: "podpilot:redbubble:selectedDesignId",
  teepublic: "podpilot:teepublic:selectedDesignId",
};
const EDITOR_VIEW_KEYS = {
  redbubble: "podpilot:redbubble:lastView",
  teepublic: "podpilot:teepublic:lastView",
};
const COMPARISON_ROUTES = [
  "/compare/podpilot-vs-merchghost-vs-merchtitans",
  "/customers/compare/podpilot-vs-merchghost-vs-merchtitans",
];

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function hasCheckoutSuccessFlag() {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get(CHECKOUT_QUERY_KEY) === CHECKOUT_QUERY_VALUE;
  } catch {
    return false;
  }
}

function clearCheckoutFlagFromUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete(CHECKOUT_QUERY_KEY);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  } catch {
    /* noop */
  }
}

function cacheDebugLog(message) {
  if (!import.meta.env.DEV) return;
  // eslint-disable-next-line no-console
  console.log(`[Cache] ${message}`);
}

function getMarketplaceSetter(marketplace, redbubbleSetter, teepublicSetter) {
  return marketplace === "teepublic" ? teepublicSetter : redbubbleSetter;
}

const ACTIVE_EXTENSION_QUEUE_STATUSES = new Set(["starting", "running", "paused"]);

function normalizeExtensionUploadStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  if (["running", "in_progress", "uploading"].includes(status)) return "uploading";
  if (["done", "success", "uploaded"].includes(status)) return "uploaded";
  if (["error", "failed", "skipped"].includes(status)) return "failed";
  if (["not_uploaded", "pending", "queued", "preparing", "ready"].includes(status)) return "not_uploaded";
  return "";
}

function normalizeUploadPlatform(value) {
  const platform = String(value || "").trim().toLowerCase();
  return DESIGN_MARKETPLACES.includes(platform) ? platform : "";
}

function readEditorIndex(marketplace) {
  try {
    const value = Number(sessionStorage.getItem(EDITOR_INDEX_KEYS[marketplace]));
    return Number.isInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeEditorIndex(marketplace, index) {
  try {
    sessionStorage.setItem(EDITOR_INDEX_KEYS[marketplace], String(Math.max(0, Number(index) || 0)));
  } catch {
    // Draft navigation still works in memory if session storage is unavailable.
  }
}

function readEditorDesignId(marketplace) {
  try {
    return sessionStorage.getItem(EDITOR_DESIGN_ID_KEYS[marketplace]) || "";
  } catch {
    return "";
  }
}

function writeEditorDesignId(marketplace, designId) {
  try {
    const key = EDITOR_DESIGN_ID_KEYS[marketplace];
    const value = String(designId || "").trim();
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // Editor selection still works in memory if session storage is unavailable.
  }
}

function readEditorView(marketplace) {
  try {
    return sessionStorage.getItem(EDITOR_VIEW_KEYS[marketplace]) === "editor" ? "editor" : "list";
  } catch {
    return "list";
  }
}

function writeEditorView(marketplace, view) {
  try {
    sessionStorage.setItem(EDITOR_VIEW_KEYS[marketplace], view === "editor" ? "editor" : "list");
  } catch {
    // View restoration still works in memory if session storage is unavailable.
  }
}

function designIdentity(design) {
  return String(design?.id || design?.local_id || design?.tempId || "").trim();
}

function findDesignIndexById(designs, designId) {
  const targetId = String(designId || "").trim();
  if (!targetId) return -1;
  return (Array.isArray(designs) ? designs : []).findIndex((design) => designIdentity(design) === targetId);
}

function logNavigation(message) {
  console.info(`[PodPilot][Navigation] ${message}`);
}

function designDedupeKeys(design, marketplace) {
  if (!design) return [];
  const keys = [];
  const safeMarketplace = design.marketplace || marketplace;
  if (design.id) keys.push(`id:${design.id}`);
  if (design.local_id) keys.push(`local:${design.local_id}`);
  if (design.tempId) keys.push(`local:${design.tempId}`);
  if (design.filename) keys.push(`file:${safeMarketplace}:${String(design.filename).trim().toLowerCase()}`);
  return keys;
}

function designDedupeKey(design, marketplace) {
  return designDedupeKeys(design, marketplace)[0] || "";
}

function isLocalDraftDesign(design) {
  const id = String(design?.id || "");
  return id.startsWith("local_") || id.startsWith("temp_") || Boolean(design?.local_id || design?.tempId);
}

function findExistingDedupeKey(aliasToKey, aliases) {
  return aliases.find((alias) => aliasToKey.has(alias));
}

function registerDedupeAliases(aliasToKey, aliases, key) {
  aliases.forEach((alias) => aliasToKey.set(alias, key));
}

function mergeDesignCollections(currentDesigns = [], incomingDesigns = [], marketplace, { prepend = false } = {}) {
  const incoming = Array.isArray(incomingDesigns) ? incomingDesigns.filter(Boolean) : [];
  if (incoming.length === 0) return Array.isArray(currentDesigns) ? currentDesigns : [];

  const byKey = new Map();
  const aliasToKey = new Map();
  const order = [];
  (Array.isArray(currentDesigns) ? currentDesigns : []).filter(Boolean).forEach((design) => {
    const aliases = designDedupeKeys(design, marketplace);
    const key = aliases[0] || "";
    if (!key) {
      order.push(design);
      return;
    }
    if (!byKey.has(key)) order.push(key);
    byKey.set(key, design);
    registerDedupeAliases(aliasToKey, aliases, key);
  });

  const incomingOrder = [];
  incoming.forEach((design) => {
    const aliases = designDedupeKeys(design, design.marketplace || marketplace);
    const existingAlias = findExistingDedupeKey(aliasToKey, aliases);
    const key = existingAlias ? aliasToKey.get(existingAlias) : aliases[0] || "";
    if (!key) {
      incomingOrder.push(design);
      return;
    }
    const existed = byKey.has(key);
    byKey.set(key, { ...(byKey.get(key) || {}), ...design });
    registerDedupeAliases(aliasToKey, aliases, key);
    if (!existed || prepend) incomingOrder.push(key);
  });

  const incomingKeySet = new Set(incomingOrder.filter((item) => typeof item === "string"));
  const nextOrder = prepend
    ? [...incomingOrder, ...order.filter((item) => !(typeof item === "string" && incomingKeySet.has(item)))]
    : [...order, ...incomingOrder.filter((item) => !(typeof item === "string" && order.includes(item)))];

  return nextOrder.map((item) => (typeof item === "string" ? byKey.get(item) : item)).filter(Boolean);
}

function SubscriptionAccessError({ error, onRetry, isRetrying }) {
  return (
    <main className="pp-workspace-loader">
      <div className="pp-workspace-loader-card">
        <header className="pp-workspace-loader-header">
          <img src="/brand/podpilot-logo.svg" alt="" width="36" height="36" />
          <span>PodPilot</span>
        </header>
        <div className="pp-workspace-loader-copy" role="status">
          <h1>Workspace access unavailable</h1>
          <p>{error}</p>
        </div>
        <button type="button" className="primary-button" onClick={onRetry} disabled={isRetrying}>
          {isRetrying ? "Checking..." : "Try again"}
        </button>
      </div>
    </main>
  );
}

function readRouteFromLocation() {
  const path = window.location.pathname.replace(/^\/+|\/+$/g, "");
  if (!path) return { route: "dashboard", tab: "designs", editor: false };
  if (path === "reset-password") return { route: "dashboard", tab: "designs", editor: false };
  if (path === "subscription") return { route: "billing", tab: "designs", editor: false };
  const [first, second] = path.split("/");
  if (first === "admin") {
    return { route: second === "affiliates" ? "admin-affiliates" : "admin", tab: "designs", editor: false };
  }
  if (first === "dashboard") {
    const nestedRoute = VALID_ROUTES.includes(second) ? second : "dashboard";
    const nestedTab = VALID_TABS.includes(path.split("/")[2]) ? path.split("/")[2] : "designs";
    return { route: nestedRoute, tab: nestedTab, editor: false };
  }
  const route = VALID_ROUTES.includes(first) ? first : "dashboard";
  const editor = isPlatformRoute(route) && second === "editor";
  const tab = VALID_TABS.includes(second) ? second : "designs";
  return { route, tab, editor };
}

function buildPath(route, tab, editorPlatform = "") {
  const safeRoute = VALID_ROUTES.includes(route) ? route : "dashboard";
  const safeTab = VALID_TABS.includes(tab) ? tab : "designs";
  if (safeRoute === "doctor") return "/dashboard/doctor";
  if (safeRoute === "trends") return "/dashboard/trends";
  if (safeRoute === "dashboard") return "/dashboard";
  if (safeRoute === "admin") return "/admin";
  if (safeRoute === "admin-affiliates") return "/admin/affiliates";
  if (editorPlatform === safeRoute && isPlatformRoute(safeRoute)) return `/${safeRoute}/editor`;
  if (safeTab === "designs") return `/${safeRoute}`;
  return `/${safeRoute}/${safeTab}`;
}

function isValidRoute(pathname) {
  const path = pathname.replace(/^\/+|\/+$/g, "");
  if (!path) return true; // "/"
  
  const segments = path.split("/");
  const first = segments[0];
  
  const staticRoutes = [
    "contact",
    "founder",
    "who-is-behind-this-tool",
    "privacy-policy",
    "terms-of-service",
    "refund-policy",
    "help-center",
    "security",
    "email-confirmed",
    "reset-password",
    "login",
    "signup",
    "listing-doctor",
    "pricing",
    "ai-listing-generator",
    "redbubble-automation-tool",
    "teepublic-automation-tool",
    "affiliate-program",
    "redbubble-upload-automation",
    "teepublic-upload-automation",
    "privacy",
    "terms",
    "help",
    "blog",
    "checkout",
    "thank-you",
    "extension-installed"
  ];
  
  if (guidePaths.includes(pathname)) return true;
  if (first === "compare") {
    return segments.length === 2 && segments[1] === "podpilot-vs-merchghost-vs-merchtitans";
  }

  if (first === "customers") {
    return segments.length === 3 && segments[1] === "compare" && segments[2] === "podpilot-vs-merchghost-vs-merchtitans";
  }

  if (staticRoutes.includes(first)) {
    return first === "blog" ? segments.length <= 2 : segments.length === 1;
  }
  
  if (first === "dashboard") {
    return segments.length === 1 || (segments.length === 2 && ["doctor", "trends"].includes(segments[1]));
  }
  
  if (first === "redbubble" || first === "teepublic") {
    if (segments.length === 1) return true;
    if (segments.length === 2) {
      return segments[1] === "import" || segments[1] === "designs" || segments[1] === "editor";
    }
    return false;
  }
  
  if (first === "profile") {
    return segments.length === 1;
  }

  if (first === "billing" || first === "subscription") {
    return segments.length === 1;
  }

  if (first === "affiliate" || first === "tutorials") return segments.length === 1;

  if (first === "admin") {
    return segments.length === 1 || (segments.length === 2 && segments[1] === "affiliates");
  }
  
  return false;
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    const saved = (readConsent()?.preferences ? localStorage.getItem("rb-theme") : null);
    if (saved) return saved;
    return "light";
  });
  useEffect(() => {
    if (readConsent()?.preferences) localStorage.setItem("rb-theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.remove("theme-light", "theme-dark");
    document.documentElement.classList.add(`theme-${theme}`);
    document.body.classList.remove("theme-light", "theme-dark");
    document.body.classList.add(`theme-${theme}`);
  }, [theme]);
  return <SiteTheme.Provider value={{theme, setTheme}}>
    <AccountAccessGate><WorkspaceApp theme={theme} setTheme={setTheme} /></AccountAccessGate>
    <ThemeToggle className="standalone-theme" />
  </SiteTheme.Provider>;
}

function WorkspaceApp({ theme, setTheme }) {
  const { loading, isAuthenticated, user, session, signOut } = useAuth();
  const authLoading = loading;
  const userId = user?.id || "";
  const isAdmin = user?.app_metadata?.role === "admin";
  const initialRoute = readRouteFromLocation();
  const [activeRoute, setActiveRoute] = useState(initialRoute.route);
  const [activeTab, setActiveTab] = useState(initialRoute.tab);
  const [editorPlatform, setEditorPlatform] = useState(initialRoute.editor ? initialRoute.route : "");
  const [editorKinds, setEditorKinds] = useState(() => ({
    redbubble: initialRoute.editor && initialRoute.route === "redbubble" ? "design" : "",
    teepublic: initialRoute.editor && initialRoute.route === "teepublic" ? "design" : "",
  }));
  const [retentionNoticeOpen, setRetentionNoticeOpen] = useState(false);

  const acknowledgeRetentionNotice = useCallback(() => {
    acknowledgeDesignRetentionNotice();
    setRetentionNoticeOpen(false);
  }, []);

  // Prevent crawlers from indexing private app and checkout routes.
  useEffect(() => {
    const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
    const publicExactPaths = [
      "/",
      "/listing-doctor",
      "/pricing",
      "/blog",
      "/ai-listing-generator",
      "/redbubble-automation-tool",
      "/teepublic-automation-tool",
      "/affiliate-program",
      "/redbubble-upload-automation",
      "/teepublic-upload-automation",
      "/help",
      "/help-center",
      "/contact",
      "/founder",
      "/who-is-behind-this-tool",
      "/privacy",
      "/privacy-policy",
      "/terms",
      "/terms-of-service",
      "/refund-policy",
      "/security",
      ...COMPARISON_ROUTES,
      ...guidePaths,
    ];
    const publicPathPrefixes = ["/blog"];
    const privateRoutes = ["tutorials", "dashboard", "redbubble", "teepublic", "billing", "subscription", "affiliate", "profile", "admin", "admin-affiliates"];
    const privatePathPrefixes = ["/tutorials", "/dashboard", "/redbubble", "/teepublic", "/billing", "/subscription", "/affiliate", "/profile", "/admin", "/admin-affiliates"];
    const privateExactPaths = ["/checkout", "/login", "/signup", "/reset-password", "/email-confirmed", "/extension-auth-success", "/extension-installed", "/thank-you", "/settings", "/queue"];
    const isPublicPath =
      publicExactPaths.includes(pathname) ||
      publicPathPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
    const isPrivate =
      !isPublicPath &&
      (privateRoutes.includes(activeRoute) ||
        privateExactPaths.includes(pathname) ||
        privatePathPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)));
    let robotsMeta = document.querySelector("meta[name='robots']");
    if (!robotsMeta) {
      robotsMeta = document.createElement("meta");
      robotsMeta.setAttribute("name", "robots");
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute("content", isPrivate ? "noindex, nofollow" : "index, follow");
  }, [activeRoute]);
  const [showImagesPanel, setShowImagesPanel] = useState(false);

  const [redbubbleDesigns, setRedbubbleDesigns] = useState([]);
  const [teepublicDesigns, setTeepublicDesigns] = useState([]);
  const [platformAccess, setPlatformAccess] = useState(DEFAULT_PLATFORM_ACCESS);
  const [subscriptionSummary, setSubscriptionSummary] = useState(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [subscriptionLoaded, setSubscriptionLoaded] = useState(false);
  const [subscriptionError, setSubscriptionError] = useState("");
  const [subscriptionUserId, setSubscriptionUserId] = useState("");
  const [isLoadingPlatformAccess, setIsLoadingPlatformAccess] = useState(true);
  const [rbEditorIndex, setRbEditorIndex] = useState(() => readEditorIndex("redbubble"));
  const [rbEditorDesignId, setRbEditorDesignId] = useState(() => (
    initialRoute.editor && initialRoute.route === "redbubble" ? readEditorDesignId("redbubble") : ""
  ));
  const [tpEditorIndex, setTpEditorIndex] = useState(() => initialRoute.editor && initialRoute.route === "teepublic" ? readEditorIndex("teepublic") : -1);
  const [tpEditorDesignId, setTpEditorDesignId] = useState(() => (
    initialRoute.editor && initialRoute.route === "teepublic" ? readEditorDesignId("teepublic") : ""
  ));
  const [platformNavState, setPlatformNavState] = useState(() => ({
    redbubble: {
      lastView: initialRoute.editor && initialRoute.route === "redbubble" ? "editor" : readEditorView("redbubble"),
      activeDesignId: initialRoute.editor && initialRoute.route === "redbubble" ? readEditorDesignId("redbubble") : readEditorDesignId("redbubble"),
      activeDesignIndex: readEditorIndex("redbubble"),
    },
    teepublic: {
      lastView: initialRoute.editor && initialRoute.route === "teepublic" ? "editor" : readEditorView("teepublic"),
      activeDesignId: initialRoute.editor && initialRoute.route === "teepublic" ? readEditorDesignId("teepublic") : readEditorDesignId("teepublic"),
      activeDesignIndex: readEditorIndex("teepublic"),
    },
  }));
  const [editorDirtyState, setEditorDirtyState] = useState({
    redbubble: false,
    teepublic: false,
  });
  const redbubbleSave = useRef(null);
  const teePublicSave = useRef(null);
  const teePublicCreateSave = useRef(null);
  const editorDirtyStateRef = useRef(editorDirtyState);
  const [unsavedResetTokens, setUnsavedResetTokens] = useState({
    redbubble: 0,
    teepublic: 0,
  });
  const [unsavedPrompt, setUnsavedPrompt] = useState({
    open: false,
    platform: "",
    action: null,
  });
  const [dashboardToast, setDashboardToast] = useState(null);
  const [uploadControlPrompt, setUploadControlPrompt] = useState({
    visible: false,
    message: "",
    isSwitching: false,
  });
  const [isLoadingDesigns, setIsLoadingDesigns] = useState(false);
  const [isRefreshingDesigns, setIsRefreshingDesigns] = useState(false);
  const hasStartedInitialDesignLoad = useRef(false);
  const hasLoadedDesigns = useRef(false);
  const previousUserIdRef = useRef("");
  const designRefreshRequestsRef = useRef(new Map());
  const uploadStatusRowSignaturesRef = useRef(new Map());
  const uploadStatusEventSignaturesRef = useRef(new Map());
  const hasHydratedUploadStatusEventsRef = useRef(false);
  const [listSyncFailed, setListSyncFailed] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const retryListRef = useRef(null);
  const [pendingStatuses, setPendingStatuses] = useState({});
  const pendingStatusesRef = useRef({});
  useEffect(() => { pendingStatusesRef.current = pendingStatuses; }, [pendingStatuses]);
  const uploadStatusFailedSyncRef = useRef(new Set());
  const redbubbleStatusReconcileInFlightRef = useRef(new Set());
  const redbubbleStatusReconciledRef = useRef(new Set());
  const subscriptionRequestRef = useRef(0);
  const subscriptionSnapshotRef = useRef({
    loaded: false,
    userId: "",
    summary: null,
    platformAccess: DEFAULT_PLATFORM_ACCESS,
  });

  const [isPasswordRecovery, setIsPasswordRecovery] = useState(
    () => window.location.pathname === "/reset-password"
  );

  useEffect(() => {
    if (authLoading) {
      debugSubscriptionLog("auth loading");
    } else {
      debugSubscriptionLog(`auth resolved user=${userId || "(none)"}`);
    }
  }, [authLoading, userId]);

  useEffect(() => {
    subscriptionSnapshotRef.current = {
      loaded: subscriptionLoaded,
      userId: subscriptionUserId,
      summary: subscriptionSummary,
      platformAccess,
    };
  }, [subscriptionLoaded, subscriptionUserId, subscriptionSummary, platformAccess]);

  useEffect(() => {
    editorDirtyStateRef.current = editorDirtyState;
  }, [editorDirtyState]);

  useEffect(() => {
    const hasDirtyEditor = Object.values(editorDirtyState).some(Boolean);
    if (!hasDirtyEditor) return undefined;

    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [editorDirtyState]);

  useEffect(() => {
    if (isAuthenticated) return;
    setUploadControlPrompt({ visible: false, message: "", isSwitching: false });
    subscriptionRequestRef.current += 1;
    previousUserIdRef.current = "";
    hasStartedInitialDesignLoad.current = false;
    hasLoadedDesigns.current = false;
    designRefreshRequestsRef.current.clear();
    uploadStatusRowSignaturesRef.current.clear();
    uploadStatusEventSignaturesRef.current.clear();
    hasHydratedUploadStatusEventsRef.current = false;
    uploadStatusFailedSyncRef.current.clear();
    redbubbleStatusReconcileInFlightRef.current.clear();
    redbubbleStatusReconciledRef.current.clear();
    setRedbubbleDesigns([]);
    setTeepublicDesigns([]);
    setIsLoadingDesigns(false);
    setPlatformAccess(DEFAULT_PLATFORM_ACCESS);
    setSubscriptionSummary(null);
    setSubscriptionLoading(false);
    setSubscriptionLoaded(false);
    setSubscriptionError("");
    setSubscriptionUserId("");
    setIsLoadingPlatformAccess(true);
    setIsRefreshingDesigns(false);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    if (previousUserIdRef.current && previousUserIdRef.current !== userId) {
      subscriptionRequestRef.current += 1;
      hasStartedInitialDesignLoad.current = false;
      hasLoadedDesigns.current = false;
      designRefreshRequestsRef.current.clear();
      uploadStatusRowSignaturesRef.current.clear();
      uploadStatusEventSignaturesRef.current.clear();
      hasHydratedUploadStatusEventsRef.current = false;
      uploadStatusFailedSyncRef.current.clear();
      redbubbleStatusReconcileInFlightRef.current.clear();
      redbubbleStatusReconciledRef.current.clear();
      setRedbubbleDesigns([]);
      setTeepublicDesigns([]);
      setPlatformAccess(DEFAULT_PLATFORM_ACCESS);
      setSubscriptionSummary(null);
      setSubscriptionLoading(false);
      setSubscriptionLoaded(false);
      setSubscriptionError("");
      setSubscriptionUserId("");
        setIsLoadingPlatformAccess(true);
      setIsLoadingDesigns(false);
      setIsRefreshingDesigns(false);
    }
    previousUserIdRef.current = userId;
  }, [isAuthenticated, userId]);

  useEffect(() => {
    if (!isAuthenticated) return;
    getDeviceId();
    void checkLocalDevice();
    window.addEventListener("focus", notifyDeviceReady);
    return () => window.removeEventListener("focus", notifyDeviceReady);
  }, [isAuthenticated, userId]);

  useEffect(() => {
    let cancelled = false;
    const handleUploadDeviceConflict = async (event) => {
      const previous = getDeviceId();
      await checkLocalDevice();
      if (cancelled) return;
      if (getDeviceId() !== previous) {
        setDashboardToast({ type: "success", message: "Local upload session synced. Try your upload again." });
        return;
      }
      setUploadControlPrompt({
        visible: true,
        message: event?.detail?.message || DEVICE_SWITCH_MESSAGE,
        isSwitching: false,
      });
    };
    window.addEventListener("podpilot:upload-device-conflict", handleUploadDeviceConflict);
    return () => {
      cancelled = true;
      window.removeEventListener("podpilot:upload-device-conflict", handleUploadDeviceConflict);
    };
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setIsPasswordRecovery(true);
    });
    return () => subscription?.subscription?.unsubscribe();
  }, []);

  const fetchSubscriptionAndAccess = useCallback(async ({
    reason = "manual",
    manageLoading = true,
    deferInactive = false,
    force = false,
  } = {}) => {
    if (!isAuthenticated || !userId) return null;
    const requestId = subscriptionRequestRef.current + 1;
    subscriptionRequestRef.current = requestId;
    const snapshot = subscriptionSnapshotRef.current;
    const needsInitialAccess = !snapshot.loaded || snapshot.userId !== userId;
    if (manageLoading && needsInitialAccess) {
      setSubscriptionLoading(true);
    }
    setSubscriptionError("");
    // A focus refresh (including closing the file picker) must not unmount
    // the editor and its file input. Only initial/account-switch loads block it.
    if (needsInitialAccess) {
      setIsLoadingPlatformAccess(true);
    }
    debugSubscriptionLog(`fetching subscription reason=${reason}`);
    try {
      let nextSubscription;
      let nextAccessRaw;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        [nextSubscription, nextAccessRaw] = await Promise.all([
          getMySubscription({ force: force || attempt > 0 }),
          getMyPlatformAccess({ force: force || attempt > 0 }),
        ]);
        if (nextSubscription?.subscription_loaded !== false &&
            nextSubscription?.degraded !== true && nextAccessRaw?.degraded !== true) break;
        if (attempt === 1) throw new Error("Subscription data is temporarily unavailable.");
      }
      if (subscriptionRequestRef.current !== requestId) return null;
      const nextAccess = normalizePlatformAccess(nextAccessRaw);
      const flags = getSubscriptionFlags(nextSubscription, true);
      debugSubscriptionLog("subscription response", nextSubscription);
      debugSubscriptionLog(
        `computed hasActiveSubscription=${flags.hasActiveSubscription} trialActive=${flags.trialActive} isWorkspaceLocked=${flags.isWorkspaceLocked}`,
      );
      setSubscriptionSummary(nextSubscription || null);
      setPlatformAccess(nextAccess);
      setSubscriptionUserId(userId);
      setSubscriptionLoaded(!(deferInactive && flags.isWorkspaceLocked));
      return { summary: nextSubscription || null, platformAccess: nextAccess, flags };
    } catch (error) {
      if (subscriptionRequestRef.current !== requestId) return null;
      const snapshot = subscriptionSnapshotRef.current;
      const hasFreshPreviousState = snapshot.loaded && snapshot.userId === userId;
      console.warn("[PodPilot] subscription refresh failed:", error?.message || error);
      setSubscriptionError(
        "Please retry. We will not switch this workspace into preview mode until your subscription check completes.",
      );
      if (hasFreshPreviousState) {
        setSubscriptionSummary(snapshot.summary || null);
        setPlatformAccess(snapshot.platformAccess || DEFAULT_PLATFORM_ACCESS);
        setSubscriptionLoaded(true);
        setSubscriptionUserId(userId);
      } else {
        setSubscriptionSummary(null);
        setPlatformAccess(DEFAULT_PLATFORM_ACCESS);
        setSubscriptionLoaded(false);
        setSubscriptionUserId("");
      }
      return null;
    } finally {
      if (subscriptionRequestRef.current !== requestId) return;
      setSubscriptionLoading(false);
      setIsLoadingPlatformAccess(false);
    }
  }, [isAuthenticated, userId]);

  const setMarketplaceDesigns = useCallback((marketplace, value, { writeCache = true } = {}) => {
    const setter = getMarketplaceSetter(marketplace, setRedbubbleDesigns, setTeepublicDesigns);
    setter((current) => {
      const nextValue = typeof value === "function" ? value(current) : value;
      const nextDesigns = Array.isArray(nextValue) ? nextValue : [];
      if (writeCache && userId) {
        const currentKeys = new Set((current || []).map((design) => designDedupeKey(design, marketplace)).filter(Boolean));
        const addedCount = nextDesigns.filter((design) => {
          const key = designDedupeKey(design, marketplace);
          return key && !currentKeys.has(key);
        }).length;
        if (addedCount > 0) {
          cacheDebugLog(`mutation add marketplace=${marketplace} count=${addedCount}`);
        } else if (nextDesigns !== current) {
          cacheDebugLog(`mutation merge marketplace=${marketplace} count=${nextDesigns.length}`);
        }
        void setCachedDesigns(userId, marketplace, nextDesigns);
      }
      return nextDesigns;
    });
  }, [userId]);

  const prependMarketplaceDesigns = useCallback((marketplace, newDesigns = []) => {
    const incoming = Array.isArray(newDesigns) ? newDesigns.filter(Boolean) : [newDesigns].filter(Boolean);
    if (incoming.length === 0) return;
    cacheDebugLog(`mutation add marketplace=${marketplace} count=${incoming.length}`);
    setMarketplaceDesigns(marketplace, (current) => mergeDesignCollections(current, incoming, marketplace, { prepend: true }));
    if (userId) {
      void prependCachedDesigns(userId, marketplace, incoming).then(() => {
        cacheDebugLog("post-import cache write success");
      });
    }
  }, [setMarketplaceDesigns, userId]);

  const setRedbubbleDesignsCached = useCallback((value) => {
    setMarketplaceDesigns("redbubble", value);
  }, [setMarketplaceDesigns]);

  const setTeepublicDesignsCached = useCallback((value) => {
    setMarketplaceDesigns("teepublic", value);
  }, [setMarketplaceDesigns]);

  const fetchFreshDesigns = useCallback((marketplace, { preserveCurrent = false, dedupe = true } = {}) => {
    if (!isAuthenticated || !userId) return Promise.resolve(null);
    const requestKey = `${userId}:${marketplace}:${preserveCurrent ? "preserve" : "replace"}`;
    const existing = dedupe ? designRefreshRequestsRef.current.get(requestKey) : null;
    if (existing) return existing;

    cacheDebugLog(`background refresh started marketplace=${marketplace}`);
    const request = listDesigns(marketplace)
      .then(async (data) => {
        const freshDesigns = Array.isArray(data?.designs) ? data.designs : [];
        if (marketplace === "redbubble") {
          freshDesigns.forEach((design) => {
            console.info(
              `[PodPilot][Redbubble] fetched design id=${design.id || design.design_id || ""} backendStatus=${design.status || ""} uploadedAt=${design.uploaded_at || ""}`,
            );
          });
        }
        if (preserveCurrent) {
          setMarketplaceDesigns(marketplace, (current) => mergeDesignCollections(current, freshDesigns, marketplace));
          await mergeCachedDesigns(userId, marketplace, freshDesigns);
        } else {
          setMarketplaceDesigns(marketplace, (current) => {
            const localDrafts = current.filter(isLocalDraftDesign);
            return localDrafts.length > 0
              ? mergeDesignCollections(freshDesigns, localDrafts, marketplace, { prepend: true })
              : freshDesigns;
          });
          await setCachedDesigns(userId, marketplace, freshDesigns);
        }
        hasLoadedDesigns.current = true;
        cacheDebugLog(`background refresh success marketplace=${marketplace} count=${freshDesigns.length}`);
        return { marketplace, designs: freshDesigns, fromBackend: true };
      })
      .finally(() => {
        if (dedupe) designRefreshRequestsRef.current.delete(requestKey);
      });

    if (dedupe) designRefreshRequestsRef.current.set(requestKey, request);
    return request;
  }, [isAuthenticated, setMarketplaceDesigns, userId]);

  const refreshDesigns = useCallback(async ({
    force = false,
    invalidate = true,
    marketplaces = DESIGN_MARKETPLACES,
    preserveCurrent = false,
    dedupe = true,
    reason = "auto",
  } = {}) => {
    if (!isAuthenticated || !userId) return;

    const safeMarketplaces = marketplaces.filter((marketplace) => DESIGN_MARKETPLACES.includes(marketplace));
    const isInitialLoad = !hasStartedInitialDesignLoad.current;
    hasStartedInitialDesignLoad.current = true;

    let hadAnyCache = false;
    const needsBackend = [];

    if (!force) {
      const cachedResults = await Promise.all(
        safeMarketplaces.map((marketplace) => getCachedDesigns(userId, marketplace)),
      );

      cachedResults.forEach((cached, index) => {
        const marketplace = safeMarketplaces[index];
        if (!cached) {
          needsBackend.push(marketplace);
          return;
        }
        hadAnyCache = true;
        hasLoadedDesigns.current = true;
        setMarketplaceDesigns(marketplace, cached.designs, { writeCache: false });
        if (!isCacheFresh(cached.cachedAt, DESIGN_CACHE_TTL_MS)) {
          needsBackend.push(marketplace);
        }
      });
    } else {
      needsBackend.push(...safeMarketplaces);
      hadAnyCache = hasLoadedDesigns.current;
      if (invalidate) {
        safeMarketplaces.forEach((marketplace) => {
          void invalidateDesignCache(userId, marketplace);
        });
      }
    }

    if (needsBackend.length === 0) {
      setIsLoadingDesigns(false);
      setIsRefreshingDesigns(false);
      return;
    }

    if (isInitialLoad && !hadAnyCache) {
      setIsLoadingDesigns(true);
    } else {
      setIsLoadingDesigns(false);
      setIsRefreshingDesigns(true);
    }

    const results = await Promise.allSettled(
      needsBackend.map((marketplace) => fetchFreshDesigns(marketplace, { preserveCurrent, dedupe })),
    );
    const failed = results.filter((result) => result.status === "rejected");
    if (failed.length > 0) {
      console.warn("[PodPilot] design refresh failed:", failed[0].reason?.message || failed[0].reason);
      setDashboardToast({
        type: "error",
        message: hadAnyCache || hasLoadedDesigns.current
          ? "Showing saved workspace. Could not refresh."
          : "Could not load designs. Please try again.",
      });
    }

    setIsLoadingDesigns(false);
    setIsRefreshingDesigns(false);
    void reason;
  }, [
    fetchFreshDesigns,
    isAuthenticated,
    setMarketplaceDesigns,
    userId,
  ]);

  const refreshAfterUpload = useCallback((marketplace, reason = "upload-complete") => {
    if (!DESIGN_MARKETPLACES.includes(marketplace)) return;
    void refreshDesigns({
      force: true,
      marketplaces: [marketplace],
      preserveCurrent: true,
      dedupe: false,
      reason,
    });
  }, [refreshDesigns]);

  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    if (hasCheckoutSuccessFlag()) return;
    void fetchSubscriptionAndAccess({ reason: "auth resolved" });
  }, [isAuthenticated, userId, fetchSubscriptionAndAccess]);

  useEffect(() => { refreshDesigns(); }, [refreshDesigns]);

  useEffect(() => {
    setPendingStatuses({});
    setRetryingSync(false);
  }, [userId]);

  function clearPendingStatus(key, expected) {
    setPendingStatuses((current) => {
      if (!current[key] || (expected && current[key] !== expected)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function queueStatusRetry(platform, id, status, error = "") {
    const key = platform + ":" + id;
    setPendingStatuses((current) => ({ ...current, [key]: {
      platform, id, status: normalizeExtensionUploadStatus(status), error,
    } }));
  }

  function syncNotice(platform) {
    if (activeRoute !== platform) return null;
    const pending = Object.entries(pendingStatuses).filter(([, item]) => item.platform === platform);
    if (!pending.length && !listSyncFailed) return null;
    async function retry() {
      if (retryingSync) return;
      const refresh = retryListRef.current;
      setRetryingSync(true);
      try {
        for (const [key, item] of pending) {
          if (!uploadStatusFailedSyncRef.current.has(key) || refresh !== retryListRef.current) continue;
          if (pendingStatusesRef.current[key] !== item) continue;
          const saved = await updateDesignStatus(item.id, {
            status: item.status, error_message: item.error || undefined, stage: "website_sync_retry",
          });
          if (refresh !== retryListRef.current || pendingStatusesRef.current[key] !== item) return;
          if (saved?.status !== item.status) throw new Error("Unconfirmed upload status");
          uploadStatusFailedSyncRef.current.delete(key);
          clearPendingStatus(key, item);
        }
        await refresh?.();
      } catch {
        setDashboardToast({ type: "error", message: "Couldn’t sync upload status. Please retry." });
      } finally {
        setRetryingSync(false);
      }
    }
    return (
      <button type="button" className="secondary-button" disabled={retryingSync} onClick={retry}
        title={pending.length ? "Upload status didn’t sync" : "Couldn’t load the latest designs"}>
        <Icon name="refresh" /> {retryingSync ? "Retrying…" : "Retry"}
      </button>
    );
  }

  // Persisted status also arrives without an extension connection or manual refresh.
  useEffect(() => {
    const marketplaces = activeRoute === "dashboard" ? DESIGN_MARKETPLACES
      : DESIGN_MARKETPLACES.includes(activeRoute) ? [activeRoute] : [];
    if (!isAuthenticated || !userId || !marketplaces.length) return undefined;
    const isList = activeRoute !== "dashboard" && !editorPlatform && activeTab !== "import";
    let cancelled = false;
    let inFlight = null;
    let timer;
    let needsFullList = isList;
    setListSyncFailed(false);
    const tick = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (inFlight) return inFlight;
      window.clearTimeout(timer);
      inFlight = Promise.allSettled(marketplaces.map(async (marketplace) => {
        try {
          const data = await listDesigns(marketplace);
          if (cancelled) return;
          if (!Array.isArray(data?.designs)) throw new Error("Invalid design list");
          const full = needsFullList && !editorDirtyStateRef.current[marketplace];
          const fresh = data.designs;
          for (const [key, item] of Object.entries(pendingStatusesRef.current)) {
            if (item.platform !== marketplace) continue;
            const row = fresh.find((design) => String(design.id || design.design_id) === item.id);
            if (row?.status === item.status) {
              uploadStatusFailedSyncRef.current.delete(key);
              clearPendingStatus(key, item);
            }
          }
          setMarketplaceDesigns(marketplace, (current) => {
            if (!full) return mergeUploadStatuses(current, fresh);
            const drafts = current.filter(isLocalDraftDesign);
            return drafts.length ? mergeDesignCollections(fresh, drafts, marketplace, { prepend: true }) : fresh;
          });
          if (full) {
            hasLoadedDesigns.current = true;
            needsFullList = false;
            setListSyncFailed(false);
          }
        } catch {
          if (!cancelled && isList) {
            needsFullList = true;
            setListSyncFailed(true);
          }
        }
      })).finally(() => {
        inFlight = null;
        if (!cancelled) timer = window.setTimeout(tick, 3000);
      });
      return inFlight;
    };
    const checkNow = () => {
      if (document.visibilityState !== "visible") return;
      needsFullList = isList;
      return tick();
    };
    retryListRef.current = checkNow;
    void tick();
    window.addEventListener("focus", checkNow);
    window.addEventListener("pageshow", checkNow);
    document.addEventListener("visibilitychange", checkNow);
    return () => {
      cancelled = true;
      retryListRef.current = null;
      window.clearTimeout(timer);
      window.removeEventListener("focus", checkNow);
      window.removeEventListener("pageshow", checkNow);
      document.removeEventListener("visibilitychange", checkNow);
    };
  }, [activeRoute, activeTab, editorPlatform, isAuthenticated, userId, setMarketplaceDesigns]);

  // Read the extension's local queue frequently while an upload is active. This is a
  // local browser message (not backend polling), so rows can update promptly without
  // increasing API traffic. A backend refresh still runs once when the queue settles.
  useEffect(() => {
    if (!isAuthenticated || !EXTENSION_ID.trim() || !window.chrome?.runtime?.sendMessage) return undefined;
    let cancelled = false;
    let timerId = null;
    let inFlight = false;
    let previousQueueStatus = "";

    const updateDesignRow = (platform, designId, status, errorMessage = "") => {
      const cleanPlatform = normalizeUploadPlatform(platform);
      const cleanDesignId = String(designId || "").trim();
      const cleanStatus = normalizeExtensionUploadStatus(status);
      if (!cleanPlatform || !cleanDesignId || !cleanStatus) return;

      const signatureKey = `${cleanPlatform}:${cleanDesignId}`;
      const signature = `${cleanStatus}:${errorMessage || ""}`;
      if (uploadStatusRowSignaturesRef.current.get(signatureKey) === signature) return;
      uploadStatusRowSignaturesRef.current.set(signatureKey, signature);

      console.info("[PodPilot Upload Status] status update received");
      console.info(`[PodPilot Upload Status] updating platform=${cleanPlatform} designId=${cleanDesignId} status=${cleanStatus}`);
      setMarketplaceDesigns(cleanPlatform, (current) => {
        let changed = false;
          const next = current.map((design) => {
            const rowId = String(design.id || design.design_id || "").trim();
            if (rowId !== cleanDesignId) return design;
            const backendAlreadyUploaded = String(design.status || "").toLowerCase() === "uploaded" || Boolean(design.uploaded_at);
            if (backendAlreadyUploaded && cleanStatus !== "uploaded") return design;
            const nextError = cleanStatus === "failed" ? (errorMessage || design.error_message || "") : "";
          if (design.status === cleanStatus && (design.error_message || "") === nextError) return design;
          changed = true;
          return { ...design, status: cleanStatus, error_message: nextError };
        });
        return changed ? next : current;
      });
    };

    const reconcileConfirmedRedbubbleUpload = async (designId) => {
      const cleanDesignId = String(designId || "").trim();
      const eventKey = `redbubble:${cleanDesignId}`;
      if (
        !cleanDesignId ||
        redbubbleStatusReconciledRef.current.has(eventKey) ||
        redbubbleStatusReconcileInFlightRef.current.has(eventKey)
      ) return;

      redbubbleStatusReconcileInFlightRef.current.add(eventKey);
      try {
        const updated = await updateDesignStatus(cleanDesignId, {
          status: "uploaded",
          stage: "website_extension_reconcile",
        });
        if (cancelled) return;
        if (normalizeUploadPlatform(updated?.marketplace) !== "redbubble" || updated?.status !== "uploaded") {
          throw new Error("Backend did not confirm the Redbubble upload status.");
        }
        redbubbleStatusReconciledRef.current.add(eventKey);
        uploadStatusFailedSyncRef.current.delete(eventKey);
        clearPendingStatus(eventKey);
        updateDesignRow("redbubble", cleanDesignId, "uploaded", "");
        void refreshDesigns({
          force: true,
          marketplaces: ["redbubble"],
          preserveCurrent: true,
          dedupe: false,
          reason: "redbubble-status-reconciled",
        });
      } catch (error) {
        if (cancelled) return;
        // The extension may have committed the same upload while this request was in flight.
        const persisted = await getDesign(cleanDesignId).catch(() => null);
        if (cancelled || redbubbleStatusReconciledRef.current.has(eventKey)) return;
        if (persisted?.status === "uploaded" && normalizeUploadPlatform(persisted.marketplace) === "redbubble") {
          redbubbleStatusReconciledRef.current.add(eventKey);
          uploadStatusFailedSyncRef.current.delete(eventKey);
          clearPendingStatus(eventKey);
          updateDesignRow("redbubble", cleanDesignId, "uploaded", "");
          return;
        }
        uploadStatusFailedSyncRef.current.add(eventKey);
        queueStatusRetry("redbubble", cleanDesignId, "uploaded");
        console.error("[PodPilot][Redbubble] website status reconciliation failed", error?.message || error);
        setDashboardToast({
          type: "error",
          message: "Redbubble upload succeeded, but its dashboard status could not be saved. Use Retry in Designs.",
        });
      } finally {
        redbubbleStatusReconcileInFlightRef.current.delete(eventKey);
      }
    };

    const scheduleNext = (delay) => {
      if (cancelled) return;
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(tick, delay);
    };

    const tick = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const ext = await sendPodPilotExtensionMessage({
          action: "get_status",
          marketplace: activeRoute === "teepublic" ? "teepublic" : "redbubble",
        });

        const extensionState = ext?.state;
        if (!ext?.ok || !extensionState || cancelled) return;
        const queueStatus = String(extensionState.status || "idle").toLowerCase();
        const queuePlatform = normalizeUploadPlatform(extensionState.marketplace);

        const queueIsActive = ACTIVE_EXTENSION_QUEUE_STATUSES.has(queueStatus);
        (Array.isArray(extensionState.queue) ? extensionState.queue : []).forEach((item) => {
          const itemStatus = normalizeExtensionUploadStatus(item.status);
          // save_designs initializes idle queue entries as pending; those are not
          // upload events and must never overwrite persisted table statuses.
          if (!queueIsActive && itemStatus === "not_uploaded") return;
          updateDesignRow(
            item.marketplace || queuePlatform,
            item.id || item.design_id,
            itemStatus,
            item.error_message || item.error || "",
          );
          const itemPlatform = normalizeUploadPlatform(item.marketplace || queuePlatform);
          if (itemPlatform === "redbubble" && itemStatus === "uploaded") {
            const designId = String(item.id || item.design_id || "").trim();
            const key = "redbubble:" + designId;
            const sync = extensionState.statusSyncEvents?.[key];
            if (sync?.backend_state === "success" && normalizeExtensionUploadStatus(sync.status) === "uploaded") {
              redbubbleStatusReconciledRef.current.add(key);
              clearPendingStatus(key);
              uploadStatusFailedSyncRef.current.delete(key);
            } else if (!uploadStatusFailedSyncRef.current.has(key)) {
              void reconcileConfirmedRedbubbleUpload(designId);
            }
          }
        });

        const isInitialStatusSyncHydration = !hasHydratedUploadStatusEventsRef.current;
        const syncEvents = Object.values(extensionState.statusSyncEvents || {});
        syncEvents.forEach((event) => {
          const platform = normalizeUploadPlatform(event?.platform);
          const designId = String(event?.designId || event?.design_id || "").trim();
          if (!platform || !designId) return;
          const eventKey = `${platform}:${designId}`;
          const eventSignature = `${event.updated_at || ""}:${event.backend_state || ""}:${event.status || ""}`;
          if (uploadStatusEventSignaturesRef.current.get(eventKey) === eventSignature) return;
          uploadStatusEventSignaturesRef.current.set(eventKey, eventSignature);

          updateDesignRow(platform, designId, event.status, event.error_message || "");
          if (event.backend_state === "success") {
            uploadStatusFailedSyncRef.current.delete(eventKey);
            clearPendingStatus(eventKey);
            console.info("[PodPilot Upload Status] backend update success");
          } else if (event.backend_state === "failed") {
            uploadStatusFailedSyncRef.current.add(eventKey);
            if (isInitialStatusSyncHydration) return;
            console.error("[PodPilot Upload Status] backend update failed");
            if (platform === "redbubble" && normalizeExtensionUploadStatus(event.status) === "uploaded") {
              void reconcileConfirmedRedbubbleUpload(designId);
            } else {
              queueStatusRetry(platform, designId, event.status, event.error_message);
              setDashboardToast({
                type: "error",
                message: event.backend_error || "Upload status changed, but it could not be saved. Use Retry in Designs.",
              });
            }
          }
        });
        hasHydratedUploadStatusEventsRef.current = true;

        const wasActive = ACTIVE_EXTENSION_QUEUE_STATUSES.has(previousQueueStatus);
        const isActive = ACTIVE_EXTENSION_QUEUE_STATUSES.has(queueStatus);
        const platformHasFailedSync = queuePlatform && Array.from(uploadStatusFailedSyncRef.current)
          .some((key) => key.startsWith(`${queuePlatform}:`));
        if (wasActive && !isActive && !platformHasFailedSync && queuePlatform) {
          void refreshDesigns({
            force: true,
            marketplaces: [queuePlatform],
            preserveCurrent: true,
            reason: "extension-complete",
          });
        }
        previousQueueStatus = queueStatus;
      } catch (error) {
        console.warn("[PodPilot Upload Status] extension status check failed:", error?.message || error);
      } finally {
        inFlight = false;
        const isActive = ACTIVE_EXTENSION_QUEUE_STATUSES.has(previousQueueStatus);
        const isPlatformPage = activeRoute === "redbubble" || activeRoute === "teepublic";
        scheduleNext(isActive || isPlatformPage ? 1000 : 30000);
      }
    };

    const checkNow = () => {
      if (document.visibilityState === "visible") scheduleNext(0);
    };
    void tick();
    window.addEventListener("focus", checkNow);
    document.addEventListener("visibilitychange", checkNow);
    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
      window.removeEventListener("focus", checkNow);
      document.removeEventListener("visibilitychange", checkNow);
    };
  }, [activeRoute, isAuthenticated, refreshDesigns, setMarketplaceDesigns]);

  // Sync designs to extension
  useEffect(() => {
    if (!isAuthenticated) return;
    const marketplace = activeRoute === "teepublic" ? "teepublic" : "redbubble";
    syncDesignsToExtension(
      marketplace === "teepublic" ? teepublicDesigns : redbubbleDesigns,
      session,
    );
  }, [redbubbleDesigns, teepublicDesigns, activeRoute, isAuthenticated, session?.access_token, session?.refresh_token, session?.expires_at]);

  // ── URL sync ─────────────────────────────────────────────────────────────
  // Push the current route/tab into the URL so refresh stays on the same page.
  useEffect(() => {
    if (!isValidRoute(window.location.pathname)) {
      return;
    }
    if (
      isPasswordRecovery ||
      window.location.pathname === "/" ||
      window.location.pathname === "/listing-doctor" ||
      window.location.pathname === "/pricing" ||
      window.location.pathname === "/ai-listing-generator" ||
      window.location.pathname === "/redbubble-automation-tool" ||
      window.location.pathname === "/teepublic-automation-tool" ||
      window.location.pathname === "/affiliate-program" ||
      window.location.pathname === "/redbubble-upload-automation" ||
      window.location.pathname === "/teepublic-upload-automation" ||
      window.location.pathname === "/checkout" ||
      window.location.pathname.startsWith("/blog") ||
      window.location.pathname === "/contact" ||
      window.location.pathname === "/founder" ||
      window.location.pathname === "/who-is-behind-this-tool" ||
      window.location.pathname === "/privacy-policy" ||
      window.location.pathname === "/privacy" ||
      window.location.pathname === "/terms-of-service" ||
      window.location.pathname === "/terms" ||
      window.location.pathname === "/refund-policy" ||
      window.location.pathname === "/help-center" ||
      window.location.pathname === "/help" ||
      window.location.pathname === "/security" ||
      guidePaths.includes(window.location.pathname) ||
      COMPARISON_ROUTES.includes(window.location.pathname) ||
      window.location.pathname === "/email-confirmed" ||
      window.location.pathname === "/login" ||
      window.location.pathname === "/signup" ||
      window.location.pathname === "/thank-you" ||
      window.location.pathname === "/extension-installed"
    ) {
      return;
    }
    const target = buildPath(activeRoute, activeTab, editorPlatform);
    const current = window.location.pathname + window.location.search + window.location.hash;
    const currentNoSearch = window.location.pathname;
    if (activeRoute === "billing" && currentNoSearch === "/subscription") {
      return;
    }
    if (currentNoSearch !== target) {
      const search = window.location.search || "";
      const hash = window.location.hash || "";
      window.history.replaceState(null, "", `${target}${search}${hash}`);
    }
    // We intentionally use replaceState so the browser back button still works
    // for top-level page changes via the navigation handler (which pushes).
    void current;
  }, [activeRoute, activeTab, editorPlatform, isPasswordRecovery]);

  // Respond to browser back/forward navigation
  useEffect(() => {
    function onPopState(event) {
      const next = readRouteFromLocation();
      const applyPopState = () => {
        setActiveRoute(next.route);
        setActiveTab(next.tab);
        setEditorPlatform(next.editor ? next.route : "");
        if (next.editor) {
          const historyKind = event.state?.editorKind;
          const historyIndex = Number(event.state?.selectedDesignIndex);
          const historyDesignId = String(event.state?.selectedDesignId || "").trim();
          if (Number.isInteger(historyIndex) && historyIndex >= 0) {
            if (next.route === "teepublic") setTpEditorIndex(historyIndex);
            else setRbEditorIndex(historyIndex);
          }
          if (next.route === "teepublic") {
            setTpEditorDesignId(historyDesignId || readEditorDesignId("teepublic"));
          } else if (next.route === "redbubble") {
            setRbEditorDesignId(historyDesignId || readEditorDesignId("redbubble"));
          }
          rememberPlatformNavigation(next.route, {
            lastView: "editor",
            activeDesignId: historyDesignId || readEditorDesignId(next.route),
            activeDesignIndex: Number.isInteger(historyIndex) && historyIndex >= 0 ? historyIndex : readEditorIndex(next.route),
          });
          setEditorKinds((current) => ({
            ...current,
            [next.route]: historyKind === "create" || historyKind === "design"
              ? historyKind
              : current[next.route] || "design",
          }));
        }
      };
      if (getDirtyNavigationPlatform()) {
        const target = buildPath(activeRoute, activeTab, editorPlatform);
        if (window.location.pathname !== target) {
          window.history.pushState(null, "", target);
        }
        guardUnsavedNavigation(applyPopState);
        return;
      }
      applyPopState();
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [activeRoute, activeTab, editorPlatform, guardUnsavedNavigation]);

  useEffect(() => {
    if (editorPlatform !== "redbubble" || editorKinds.redbubble !== "design") return;
    if (isLoadingDesigns || !hasLoadedDesigns.current) return;
    if (redbubbleDesigns.length === 0) {
      handleEditorUnavailable("redbubble", "no-designs");
      return;
    }
    if (rbEditorDesignId) {
      const idIndex = findDesignIndexById(redbubbleDesigns, rbEditorDesignId);
      if (idIndex >= 0) {
        if (idIndex !== rbEditorIndex) setRbEditorIndex(idIndex);
        rememberPlatformNavigation("redbubble", {
          lastView: "editor",
          activeDesignId: rbEditorDesignId,
          activeDesignIndex: idIndex,
        });
        logNavigation(`editor restored platform=redbubble designId=${rbEditorDesignId} filename=${redbubbleDesigns[idIndex]?.filename || ""}`);
        return;
      }
      handleEditorUnavailable("redbubble", "active-design-missing");
      return;
    }
    const fallbackIndex = Math.max(0, Math.min(rbEditorIndex || 0, redbubbleDesigns.length - 1));
    const fallbackDesign = redbubbleDesigns[fallbackIndex];
    const fallbackId = designIdentity(fallbackDesign);
    if (fallbackId) {
      setRbEditorIndex(fallbackIndex);
      setRbEditorDesignId(fallbackId);
      rememberPlatformNavigation("redbubble", {
        lastView: "editor",
        activeDesignId: fallbackId,
        activeDesignIndex: fallbackIndex,
      });
      logNavigation(`editor restored platform=redbubble designId=${fallbackId} filename=${fallbackDesign.filename || ""}`);
    }
  }, [editorKinds.redbubble, editorPlatform, isLoadingDesigns, rbEditorDesignId, rbEditorIndex, redbubbleDesigns]);

  useEffect(() => {
    if (editorPlatform !== "teepublic" || editorKinds.teepublic !== "design") return;
    if (isLoadingDesigns || !hasLoadedDesigns.current) return;
    if (teepublicDesigns.length === 0) {
      handleEditorUnavailable("teepublic", "no-designs");
      return;
    }
    if (tpEditorDesignId) {
      const idIndex = findDesignIndexById(teepublicDesigns, tpEditorDesignId);
      if (idIndex >= 0) {
        if (idIndex !== tpEditorIndex) setTpEditorIndex(idIndex);
        rememberPlatformNavigation("teepublic", {
          lastView: "editor",
          activeDesignId: tpEditorDesignId,
          activeDesignIndex: idIndex,
        });
        logNavigation(`editor restored platform=teepublic designId=${tpEditorDesignId} filename=${teepublicDesigns[idIndex]?.filename || ""}`);
        return;
      }
      handleEditorUnavailable("teepublic", "active-design-missing");
      return;
    }
    const fallbackIndex = Math.max(0, Math.min(tpEditorIndex || 0, teepublicDesigns.length - 1));
    const fallbackDesign = teepublicDesigns[fallbackIndex];
    const fallbackId = designIdentity(fallbackDesign);
    if (fallbackId) {
      setTpEditorIndex(fallbackIndex);
      setTpEditorDesignId(fallbackId);
      rememberPlatformNavigation("teepublic", {
        lastView: "editor",
        activeDesignId: fallbackId,
        activeDesignIndex: fallbackIndex,
      });
      logNavigation(`editor restored platform=teepublic designId=${fallbackId} filename=${fallbackDesign.filename || ""}`);
    }
  }, [editorKinds.teepublic, editorPlatform, isLoadingDesigns, teepublicDesigns, tpEditorDesignId, tpEditorIndex]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const rawToast = localStorage.getItem("rb-dashboard-toast");
    if (!rawToast) return;
    try { setDashboardToast(JSON.parse(rawToast)); } catch { setDashboardToast({ type: "success", message: AUTH_MESSAGES.loginSuccess }); }
    localStorage.removeItem("rb-dashboard-toast");
  }, [isAuthenticated]);

  useEffect(() => {
    if (!dashboardToast) return undefined;
    const timer = window.setTimeout(() => setDashboardToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [dashboardToast]);

  useEffect(() => {
    if (!isAuthenticated || !userId) return undefined;
    const deadline = entitlementDeadline(subscriptionSummary);
    const refresh = () => {
      setSubscriptionSummary((value) => applySubscriptionDeadline(value));
      setPlatformAccess((value) => applySubscriptionDeadline(value));
      void fetchSubscriptionAndAccess({ reason: "entitlement deadline or focus", force: true, manageLoading: false });
    };
    const timer = Number.isFinite(deadline) && deadline > Date.now()
      ? window.setTimeout(refresh, Math.min(deadline - Date.now() + 1, 2147483647)) : null;
    window.addEventListener("focus", refresh);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [isAuthenticated, userId, subscriptionSummary, fetchSubscriptionAndAccess]);

  const refreshSubscriptionAfterCheckout = useCallback(async () => {
    if (!isAuthenticated || !userId) return false;
    debugSubscriptionLog("checkout completed, refreshing subscription");
    setDashboardToast({
      type: "success",
      message: "Subscription started. Verifying your plan...",
    });
    setSubscriptionLoading(true);
    setSubscriptionError("");
    let sawBackendResponse = false;
    for (let attempt = 0; attempt < SUBSCRIPTION_POLL_ATTEMPTS; attempt += 1) {
      const result = await fetchSubscriptionAndAccess({
        reason: `checkout poll ${attempt + 1}`,
        manageLoading: false,
        deferInactive: true,
        force: true,
      });
      if (result) {
        sawBackendResponse = true;
      }
      if (result?.flags && !result.flags.isWorkspaceLocked) {
        setSubscriptionLoaded(true);
        setSubscriptionLoading(false);
        clearCheckoutFlagFromUrl();
        setDashboardToast({
          type: "success",
          message: "Subscription confirmed. Your workspace is unlocked.",
        });
        return true;
      }
      if (attempt < SUBSCRIPTION_POLL_ATTEMPTS - 1) {
        await wait(SUBSCRIPTION_POLL_INTERVAL_MS);
      }
    }
    setSubscriptionLoading(false);
    clearCheckoutFlagFromUrl();
    if (sawBackendResponse) {
      setSubscriptionLoaded(true);
      setDashboardToast({
        type: "error",
        message: "Payment received but subscription is still syncing. Please wait or refresh.",
      });
    } else {
      setSubscriptionLoaded(false);
      setSubscriptionError(
        "Payment received but subscription is still syncing. Please wait or refresh.",
      );
    }
    return false;
  }, [fetchSubscriptionAndAccess, isAuthenticated, userId]);

  useEffect(() => {
    if (!isAuthenticated || !userId || !hasCheckoutSuccessFlag()) return;
    void refreshSubscriptionAfterCheckout();
  }, [isAuthenticated, userId, refreshSubscriptionAfterCheckout]);

  useEffect(() => {
    if (!isAuthenticated || authLoading || isPasswordRecovery) return;
    rememberSignIn();
    const path = window.location.pathname;
    const login = path === "/login" || path === "/signup";
    const waiting = window.history.state?.waitingForConfirmation;
    const confirming = new URLSearchParams(window.location.search).has("confirmed");
    const selection = login && !waiting
      ? readSelection() || (confirming && signupSelection(userId))
      : path === "/dashboard" ? takeGoogle() : null;
    if (selection) {
      clearSignup(userId);
      window.location.replace(checkoutPath("/checkout", selection));
      return;
    }
    if (login) {
      if (waiting) window.location.replace("/dashboard");
      else window.history.replaceState(null, "", "/dashboard" + window.location.search + window.location.hash);
    }
  }, [isAuthenticated, authLoading, userId, isPasswordRecovery]);

  function handleImportComplete(persistedDesigns) {
    const marketplace = activeRoute === "teepublic" ? "teepublic" : "redbubble";
    const importedDesigns = Array.isArray(persistedDesigns) ? persistedDesigns : [];
    if (importedDesigns.length > 0) {
      void recordFirstImport(userId, importedDesigns, listDesigns);
      prependMarketplaceDesigns(marketplace, importedDesigns);
    }
    setActiveTab("designs");
    const target = buildPath(activeRoute, "designs");
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
    cacheDebugLog("post-import background refresh started");
    void refreshDesigns({
      force: true,
      invalidate: importedDesigns.length === 0,
      marketplaces: [marketplace],
      preserveCurrent: importedDesigns.length > 0,
      reason: "import",
    });
  }

  function handleDesignsCopied(targetMarketplace, copiedDesigns = []) {
    if (!DESIGN_MARKETPLACES.includes(targetMarketplace)) return;
    const incoming = Array.isArray(copiedDesigns) ? copiedDesigns.filter(Boolean) : [];
    if (incoming.length > 0) {
      prependMarketplaceDesigns(targetMarketplace, incoming);
    }
    void refreshDesigns({
      force: true,
      marketplaces: [targetMarketplace],
      preserveCurrent: true,
      dedupe: true,
      reason: "cross-platform-copy",
    });
  }

  function setPlatformUnsaved(platform, isDirty) {
    if (!isPlatformRoute(platform)) return;
    const nextValue = Boolean(isDirty);
    if (editorDirtyStateRef.current[platform] !== nextValue) {
      editorDirtyStateRef.current = {
        ...editorDirtyStateRef.current,
        [platform]: nextValue,
      };
    }
    setEditorDirtyState((current) => (
      current[platform] === nextValue
        ? current
        : { ...current, [platform]: nextValue }
    ));
  }

  function getDirtyNavigationPlatform() {
    if (isPlatformRoute(editorPlatform) && editorDirtyStateRef.current[editorPlatform]) {
      return editorPlatform;
    }
    if (isPlatformRoute(activeRoute) && editorDirtyStateRef.current[activeRoute]) {
      return activeRoute;
    }
    return DESIGN_MARKETPLACES.find((platform) => editorDirtyStateRef.current[platform]) || "";
  }

  function clearPlatformUnsaved(platform) {
    if (!isPlatformRoute(platform)) return;
    setPlatformUnsaved(platform, false);
    setUnsavedResetTokens((current) => ({
      ...current,
      [platform]: current[platform] + 1,
    }));
  }

  function guardUnsavedNavigation(action) {
    const dirtyPlatform = getDirtyNavigationPlatform();
    if (!dirtyPlatform) {
      action();
      return true;
    }
    setUnsavedPrompt({
      open: true,
      platform: dirtyPlatform,
      action,
    });
    return false;
  }

  function stayOnUnsavedEditor() {
    setUnsavedPrompt({ open: false, platform: "", action: null });
  }

  function leaveUnsavedEditor() {
    const pending = unsavedPrompt;
    if (pending.platform) clearPlatformUnsaved(pending.platform);
    setUnsavedPrompt({ open: false, platform: "", action: null });
    if (typeof pending.action === "function") pending.action();
  }

  function rememberPlatformNavigation(platform, patch = {}) {
    if (!isPlatformRoute(platform)) return;
    setPlatformNavState((current) => {
      const previous = current[platform] || { lastView: "list", activeDesignId: "", activeDesignIndex: 0 };
      const next = { ...previous, ...patch };
      if (patch.lastView) writeEditorView(platform, next.lastView);
      if (Object.prototype.hasOwnProperty.call(patch, "activeDesignId")) {
        writeEditorDesignId(platform, next.activeDesignId || "");
      }
      if (Object.prototype.hasOwnProperty.call(patch, "activeDesignIndex")) {
        writeEditorIndex(platform, next.activeDesignIndex || 0);
      }
      return { ...current, [platform]: next };
    });
  }

  function restorePlatformNavigation(platform) {
    const designs = platform === "teepublic" ? teepublicDesigns : redbubbleDesigns;
    const state = platformNavState[platform] || {};
    const restoreView = state.lastView === "editor" ? "editor" : "list";
    const activeDesignId = String(state.activeDesignId || readEditorDesignId(platform) || "").trim();
    const activeDesignIndex = Number.isInteger(state.activeDesignIndex) ? state.activeDesignIndex : readEditorIndex(platform);
    logNavigation(`switch platform=${platform} restoreView=${restoreView} activeDesignId=${activeDesignId}`);

    setActiveRoute(platform);
    setActiveTab("designs");

    if (restoreView === "editor") {
      const idIndex = findDesignIndexById(designs, activeDesignId);
      const fallbackDesign = activeDesignId
        ? null
        : designs[Math.max(0, Math.min(activeDesignIndex || 0, Math.max(0, designs.length - 1)))] || null;
      const resolvedDesign = idIndex >= 0 ? designs[idIndex] : fallbackDesign;
      const canWaitForDesignLoad = activeDesignId && (!hasLoadedDesigns.current || isLoadingDesigns);

      if (resolvedDesign || canWaitForDesignLoad) {
        const resolvedId = designIdentity(resolvedDesign) || activeDesignId;
        const resolvedIndex = idIndex >= 0 ? idIndex : Math.max(0, activeDesignIndex || 0);
        if (platform === "teepublic") {
          setTpEditorIndex(resolvedIndex);
          setTpEditorDesignId(resolvedId);
        } else {
          setRbEditorIndex(resolvedIndex);
          setRbEditorDesignId(resolvedId);
        }
        rememberPlatformNavigation(platform, {
          lastView: "editor",
          activeDesignId: resolvedId,
          activeDesignIndex: resolvedIndex,
        });
        setEditorKinds((current) => ({ ...current, [platform]: "design" }));
        setEditorPlatform(platform);
        const target = buildPath(platform, "designs", platform);
        const historyState = {
          editorPlatform: platform,
          editorKind: "design",
          selectedDesignIndex: resolvedIndex,
          selectedDesignId: resolvedId,
        };
        if (window.location.pathname !== target) window.history.pushState(historyState, "", target);
        else window.history.replaceState(historyState, "", target);
        if (resolvedDesign) {
          logNavigation(`editor restored platform=${platform} designId=${resolvedId} filename=${resolvedDesign.filename || ""}`);
        }
        return;
      }

      logNavigation(`fallback to list reason=missing-active-design platform=${platform} activeDesignId=${activeDesignId}`);
    }

    setEditorPlatform("");
    const target = buildPath(platform, "designs");
    if (window.location.pathname !== target) {
      window.history.pushState({ editorPlatform: "", editorKind: "" }, "", target);
    }
  }

  function handleNavigate(route) {
    guardUnsavedNavigation(() => applyNavigate(route));
  }

  function applyNavigate(route) {
    if (isPlatformRoute(route)) {
      restorePlatformNavigation(route);
      return;
    }
    setActiveRoute(route);
    setActiveTab("designs");
    setEditorPlatform("");
    const target = buildPath(route, "designs");
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
  }

  function handleTabChange(nextTab) {
    guardUnsavedNavigation(() => applyTabChange(nextTab));
  }

  function applyTabChange(nextTab) {
    setActiveTab(nextTab);
    setEditorPlatform("");
    const target = buildPath(activeRoute, nextTab);
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
  }

  function handleOpenEditor(platform, kind = "design", index = null, designId = "") {
    if (!isPlatformRoute(platform)) return;
    const designs = platform === "teepublic" ? teepublicDesigns : redbubbleDesigns;
    const selectedDesignId = String(designId || "").trim();
    const designFromIdIndex = findDesignIndexById(designs, selectedDesignId);
    const designFromId = designFromIdIndex >= 0 ? designs[designFromIdIndex] : null;
    const designFromIndex = Number.isInteger(index) && index >= 0 ? designs[index] : null;
    const requestedDesign = designFromId || designFromIndex || null;
    const nextDesignId = selectedDesignId || designIdentity(requestedDesign);
    const nextIndex = designFromIdIndex >= 0
      ? designFromIdIndex
      : (Number.isInteger(index) && index >= 0 ? index : Math.max(0, findDesignIndexById(designs, nextDesignId)));

    if (Number.isInteger(nextIndex) && nextIndex >= 0) {
      if (platform === "teepublic") setTpEditorIndex(nextIndex);
      else setRbEditorIndex(nextIndex);
    }
    if (nextDesignId) {
      if (platform === "teepublic") setTpEditorDesignId(nextDesignId);
      else setRbEditorDesignId(nextDesignId);
    }
    rememberPlatformNavigation(platform, {
      lastView: kind === "design" ? "editor" : "list",
      activeDesignId: kind === "design" ? nextDesignId : "",
      activeDesignIndex: Number.isInteger(nextIndex) && nextIndex >= 0 ? nextIndex : 0,
    });
    if (kind === "design") {
      logNavigation(`editor restored platform=${platform} designId=${nextDesignId || ""} filename=${requestedDesign?.filename || ""}`);
    }
    setEditorKinds((current) => ({ ...current, [platform]: kind }));
    setActiveRoute(platform);
    setActiveTab("designs");
    setEditorPlatform(platform);
    const target = buildPath(platform, "designs", platform);
    const historyState = {
      editorPlatform: platform,
      editorKind: kind,
      selectedDesignIndex: Number.isInteger(nextIndex) && nextIndex >= 0 ? nextIndex : 0,
      selectedDesignId: kind === "design" ? nextDesignId : "",
    };
    if (window.location.pathname !== target) {
      window.history.pushState(historyState, "", target);
    } else {
      window.history.replaceState(historyState, "", target);
    }
  }

  function handleBackToDesigns(platform) {
    guardUnsavedNavigation(() => applyBackToDesigns(platform));
  }

  function applyBackToDesigns(platform) {
    setActiveRoute(platform);
    setActiveTab("designs");
    setEditorPlatform("");
    rememberPlatformNavigation(platform, { lastView: "list" });
    const target = buildPath(platform, "designs");
    if (window.location.pathname !== target) window.history.pushState({ editorPlatform: "", editorKind: "" }, "", target);
  }

  function handleEditorUnavailable(platform, reason = "active-design-unavailable") {
    logNavigation(`fallback to list reason=${reason} platform=${platform}`);
    rememberPlatformNavigation(platform, { lastView: "list" });
    setEditorKinds((current) => ({ ...current, [platform]: "" }));
    setDashboardToast({
      type: "info",
      message: `No ${platform === "teepublic" ? "TeePublic" : "Redbubble"} design is available to edit. Add or import a design first.`,
    });
    setActiveRoute(platform);
    setActiveTab("designs");
    setEditorPlatform("");
    window.history.replaceState(null, "", buildPath(platform, "designs"));
  }

  async function handleSignOut() {
    localStorage.setItem("rb-auth-toast", JSON.stringify({ type: "success", message: AUTH_MESSAGES.logoutSuccess }));
    try {
      await clearDesignCacheForUser(userId);
      setRedbubbleDesigns([]);
      setTeepublicDesigns([]);
      await signOut();
    } catch (error) {
      localStorage.removeItem("rb-auth-toast");
      setDashboardToast({ type: "error", message: error?.message || "Logout failed." });
    }
  }

  async function handleUploadControlSwitch() {
    setUploadControlPrompt((current) => ({ ...current, isSwitching: true }));
    try {
      await switchDevice();
      notifyDeviceReady();
      setUploadControlPrompt({ visible: false, message: "", isSwitching: false });
      setDashboardToast({
        type: "success",
        message: "Upload control switched to this device.",
      });
    } catch (error) {
      const { message } = parseDeviceError(error);
      setUploadControlPrompt({
        visible: true,
        message: message || DEVICE_SWITCH_MESSAGE,
        isSwitching: false,
      });
    }
  }

  // ── Render gates ──────────────────────────────────────────────────────────
  if (!isValidRoute(window.location.pathname)) {
    return <NotFoundPage theme={theme} setTheme={setTheme} />;
  }

  if (isPasswordRecovery) {
    return <ResetPasswordPage onBackToSignIn={() => { setIsPasswordRecovery(false); window.history.replaceState(null, "", "/dashboard"); }} />;
  }

  if (isAuthenticated && ["/login", "/signup"].includes(window.location.pathname) && readSelection()) {
    return <WorkspaceLoading />;
  }

  if (window.location.pathname === "/email-confirmed") {
    return <EmailConfirmedPage />;
  }

  if (window.location.pathname === "/") {
    return <LandingPage theme={theme} setTheme={setTheme} />;
  }

  if (window.location.pathname === "/listing-doctor") return <ListingDoctor />;
  if (window.location.pathname === "/pricing") {
    return <PricingPage theme={theme} setTheme={setTheme} subscriptionSummary={subscriptionSummary} />;
  }

  if (guidePaths.includes(window.location.pathname)) {
    return <ToolGuide guidePath={window.location.pathname} theme={theme} setTheme={setTheme} />;
  }

  if (COMPARISON_ROUTES.includes(window.location.pathname)) {
    return <ComparisonPage theme={theme} setTheme={setTheme} />;
  }

  if (window.location.pathname === "/redbubble-automation-tool") {
    return <RedbubbleAutomationToolPage theme={theme} setTheme={setTheme} />;
  }

  if (window.location.pathname === "/teepublic-automation-tool") {
    return <TeePublicAutomationToolPage />;
  }

  if (window.location.pathname === "/affiliate-program") {
    return <AffiliateProgramPage theme={theme} setTheme={setTheme} />;
  }

  const seoRouteAliases = {
    "/ai-listing-generator": "ai-listing-generator-for-print-on-demand",
    "/redbubble-upload-automation": "redbubble-upload-automation",
    "/teepublic-upload-automation": "teepublic-upload-automation",
  };
  if (seoRouteAliases[window.location.pathname]) {
    return (
      <BlogPage
        theme={theme}
        setTheme={setTheme}
        slug={seoRouteAliases[window.location.pathname]}
        canonicalPath={window.location.pathname}
      />
    );
  }

  if (window.location.pathname === "/checkout") {
    return <CheckoutPage theme={theme} setTheme={setTheme} />;
  }

  if (window.location.pathname === "/blog" || window.location.pathname.startsWith("/blog/")) {
    const slug = window.location.pathname.replace(/^\/blog\/?/, "").replace(/\/+$/, "");
    return <BlogPage theme={theme} setTheme={setTheme} slug={slug} />;
  }

  if (window.location.pathname === "/contact") {
    return <ContactPage />;
  }

  if (window.location.pathname === "/founder" || window.location.pathname === "/who-is-behind-this-tool") {
    return <FounderPage />;
  }

  if (window.location.pathname === "/privacy-policy" || window.location.pathname === "/privacy") {
    return <PrivacyPolicyPage />;
  }

  if (window.location.pathname === "/terms-of-service" || window.location.pathname === "/terms") {
    return <TermsOfServicePage />;
  }

  if (window.location.pathname === "/refund-policy") {
    return <RefundPolicyPage />;
  }

  if (window.location.pathname === "/help-center" || window.location.pathname === "/help") {
    return <HelpCenterPage />;
  }

  if (window.location.pathname === "/security") {
    return <SecurityPage />;
  }

  if (window.location.pathname === "/thank-you" || window.location.pathname === "/extension-installed") {
    return <ThankYouPage />;
  }

  if (authLoading) return /^\/(?:dashboard|redbubble|teepublic|queue|profile)(?:\/|$)/.test(window.location.pathname)
    ? <WorkspaceLoading />
    : null;

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const isExtensionAuth = new URLSearchParams(window.location.search).get("source") === "extension";
  if (isExtensionAuth) {
    return <ExtensionAuthSuccess session={session} />;
  }

  if (subscriptionError && !subscriptionLoaded && !subscriptionLoading) {
    return (
      <SubscriptionAccessError
        error={subscriptionError}
        isRetrying={subscriptionLoading}
        onRetry={() => fetchSubscriptionAndAccess({ reason: "retry" })}
      />
    );
  }

  if (subscriptionLoading || !subscriptionLoaded) {
    return <WorkspaceLoading />;
  }

  // ── Marketplace-specific state ────────────────────────────────────────────
  const redbubbleImages = deriveImagesFromDesigns(redbubbleDesigns);
  const teepublicImages = deriveImagesFromDesigns(teepublicDesigns);
  const subscriptionFlags = getSubscriptionFlags(subscriptionSummary, subscriptionLoaded);
  const workspaceLocked = subscriptionFlags.isWorkspaceLocked;
  const activePlatformLocked = (
    subscriptionLoaded &&
    !subscriptionLoading &&
    !isLoadingPlatformAccess &&
    isPlatformRoute(activeRoute) &&
    !platformAccess?.[activeRoute]
  );
  const redbubbleLocked = subscriptionLoaded && !subscriptionLoading && !isLoadingPlatformAccess && !platformAccess?.redbubble;
  const teepublicLocked = subscriptionLoaded && !subscriptionLoading && !isLoadingPlatformAccess && !platformAccess?.teepublic;
  const isPastDue = subscriptionSummary?.is_past_due === true || subscriptionSummary?.status === "past_due";
  const paymentRecoveryRequired = isPastDue && subscriptionSummary?.past_due_grace_active !== true;
  const openPaymentRecovery = async () => {
    const data = await createBillingPortalSession();
    if (!data?.url) throw new Error("Paddle did not return a portal URL.");
    window.open(data.url, "_blank", "noopener,noreferrer");
  };
  const handleLockedPaidFeature = paymentRecoveryRequired
    ? () => openPaymentRecovery().catch((error) => {
        const detail = error?.response?.data?.detail;
        setDashboardToast({
          type: "error",
          message: typeof detail === "string" && detail
            ? detail
            : "Could not open the billing portal. Please try again.",
        });
      })
    : openPricing;
  debugSubscriptionLog(`route decision route=${activeRoute} workspaceLocked=${workspaceLocked} platformLocked=${activePlatformLocked}`);

  return (
    <>
      <div className={`pp-app theme-${theme}`}>
        <Sidebar
          activeRoute={activeRoute}
          onNavigate={handleNavigate}
          platformAccess={platformAccess}
        />

      <main className="pp-main">
        {/* Toast */}
        {dashboardToast && (
          <div className={`app-toast app-toast-${dashboardToast.type}`} role="status">
            <span>{dashboardToast.message}</span>
            <button type="button" onClick={() => setDashboardToast(null)} aria-label="Dismiss"><Icon name="x" /></button>
          </div>
        )}

        {uploadControlPrompt.visible && (
          <div className="upload-control-prompt" role="alertdialog" aria-live="assertive" aria-label="Upload session already active">
            <div>
              <strong>Upload session already active</strong>
              <span>{uploadControlPrompt.message || DEVICE_SWITCH_MESSAGE} Switching disconnects the other upload session.</span>
            </div>
            <div className="upload-control-prompt-actions">
              <button type="button" className="primary-button" onClick={handleUploadControlSwitch} disabled={uploadControlPrompt.isSwitching}>
                {uploadControlPrompt.isSwitching ? "Switching..." : "Switch to this device"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setUploadControlPrompt({ visible: false, message: "", isSwitching: false })}
              >
                Not now
              </button>
            </div>
          </div>
        )}

        {(activeRoute === "dashboard" || isPlatformRoute(activeRoute)) && isPastDue && (
          <PaymentRecoveryBanner
            summary={subscriptionSummary}
            onRecoverPayment={openPaymentRecovery}
          />
        )}

        {(activeRoute === "dashboard" || isPlatformRoute(activeRoute)) && workspaceLocked && !isPastDue && (
          <PreviewModeBanner />
        )}

        {activeRoute === "tutorials" && <TutorialsPage />}

        {/* Dashboard */}
        {activeRoute === "doctor" && <DoctorHistory key={userId} summary={subscriptionSummary} />}
        {activeRoute === "trends" && <PodTrends key={userId} />}
        {activeRoute === "dashboard" && (
          <Dashboard
            userId={userId}
            onUploadedDesignsDeleted={(ids) => {
              const deleted = new Set(ids);
              DESIGN_MARKETPLACES.forEach(platform => {
                setMarketplaceDesigns(platform, current => current.filter(row => !deleted.has(row.id)));
              });
            }}
            redbubbleDesigns={redbubbleDesigns}
            teepublicDesigns={teepublicDesigns}
            isLoading={isLoadingDesigns}
            isRefreshing={isRefreshingDesigns && hasLoadedDesigns.current}
            onNavigate={handleNavigate}
            theme={theme}
            setTheme={setTheme}
            platformAccess={platformAccess}
            subscriptionSummary={subscriptionSummary}
            isWorkspaceLocked={workspaceLocked}
          />
        )}

        {/* Redbubble — direct to designs, import opens inline */}
        {(
          <div hidden={activeRoute !== "redbubble"} className={`pp-marketplace-view${redbubbleLocked ? " is-workspace-locked" : ""}`}>
            {isLoadingPlatformAccess || isLoadingDesigns ? (
              <div className="pp-loading"><strong>Loading Redbubble access...</strong></div>
            ) : activeRoute === "redbubble" && activeTab === "import" ? (
              <ImportDesigns
                onImportComplete={handleImportComplete}
                onBackToDesigns={() => handleTabChange("designs")}
                existingDesigns={redbubbleDesigns}
                isWorkspaceLocked={redbubbleLocked}
                onLockedAction={handleLockedPaidFeature}
              />
            ) : (
              <>
                <DesignManager
                  designs={redbubbleDesigns}
                  uploadedImages={redbubbleImages}
                  onDesignsChange={setRedbubbleDesignsCached}
                  onImportClick={() => redbubbleLocked ? handleLockedPaidFeature() : handleTabChange("import")}
                  onUploadImagesClick={() => redbubbleLocked ? handleLockedPaidFeature() : setShowImagesPanel((c) => !c)}
                  onImagesUploaded={() => refreshAfterUpload("redbubble", "images-uploaded")}
                  onDesignsCopied={handleDesignsCopied}
                  onRefreshFromBackend={() => refreshDesigns({
                    force: true,
                    marketplaces: ["redbubble"],
                    dedupe: false,
                    reason: "design-mutation",
                  })}
                  syncNotice={syncNotice("redbubble")}
                  editorMode={editorPlatform === "redbubble"}
                  editorKind={editorKinds.redbubble}
                  selectedDesignIndex={rbEditorIndex}
                  selectedDesignId={rbEditorDesignId}
                  onSelectedDesignIndexChange={(index) => {
                    setRbEditorIndex(index);
                    rememberPlatformNavigation("redbubble", { activeDesignIndex: index });
                  }}
                  onSelectedDesignIdChange={(designId) => {
                    setRbEditorDesignId(designId);
                    rememberPlatformNavigation("redbubble", { activeDesignId: designId });
                  }}
                  onEditorOpen={(kind, index, designId) => handleOpenEditor("redbubble", kind, index, designId)}
                  onBackToDesigns={() => handleBackToDesigns("redbubble")}
                  onEditorUnavailable={() => handleEditorUnavailable("redbubble")}
                  saveBeforeLeaveRef={redbubbleSave}
                  onUnsavedChangesChange={(isDirty) => setPlatformUnsaved("redbubble", isDirty)}
                  unsavedResetToken={unsavedResetTokens.redbubble}
                  designsLoaded={hasLoadedDesigns.current}
                  userId={user?.id || ""}
                  isLoading={isLoadingDesigns}
                  isWorkspaceLocked={redbubbleLocked}
                  onLockedAction={handleLockedPaidFeature}
                />
                {editorPlatform !== "redbubble" && showImagesPanel && <ImageGrid marketplace="redbubble" designs={redbubbleDesigns} uploadedImages={redbubbleImages} onImagesUploaded={() => refreshAfterUpload("redbubble", "images-uploaded")} userId={user?.id || ""} isWorkspaceLocked={redbubbleLocked} onLockedAction={handleLockedPaidFeature} />}
              </>
            )}
          </div>
        )}

        {/* TeePublic — direct to designs, import opens inline */}
        {(
          <div hidden={activeRoute !== "teepublic"} className={`pp-marketplace-view${teepublicLocked ? " is-workspace-locked" : ""}`}>
            {isLoadingPlatformAccess || isLoadingDesigns ? (
              <div className="pp-loading"><strong>Loading TeePublic access...</strong></div>
            ) : activeRoute === "teepublic" && activeTab === "import" ? (
              <TeePublicImport
                onImportComplete={handleImportComplete}
                onBackToDesigns={() => handleTabChange("designs")}
                existingDesigns={teepublicDesigns}
                isWorkspaceLocked={teepublicLocked}
                onLockedAction={handleLockedPaidFeature}
              />
            ) : (
              <>
                {tpEditorIndex >= 0 && (
                  <div hidden={editorPlatform !== "teepublic" || editorKinds.teepublic !== "design"}>
                    <TeePublicEditor
                    designs={teepublicDesigns}
                    activeIndex={tpEditorIndex}
                    activeDesignId={tpEditorDesignId}
                    onActiveIndexChange={(index) => {
                      setTpEditorIndex(index);
                      rememberPlatformNavigation("teepublic", { activeDesignIndex: index });
                    }}
                    onActiveDesignIdChange={(designId) => {
                      setTpEditorDesignId(designId);
                      rememberPlatformNavigation("teepublic", { activeDesignId: designId });
                    }}
                    onDesignsChange={setTeepublicDesignsCached}
                    onImagesUploaded={() => refreshAfterUpload("teepublic", "images-uploaded")}
                    onRefreshFromBackend={() => refreshDesigns({
                      force: true,
                      marketplaces: ["teepublic"],
                      preserveCurrent: true,
                      dedupe: false,
                      reason: "teepublic-editor-mutation",
                    })}
                    onBack={() => handleBackToDesigns("teepublic")}
                    saveBeforeLeaveRef={teePublicSave}
                    onUnsavedChangesChange={editorKinds.teepublic === "design" ? (dirty) => setPlatformUnsaved("teepublic", dirty) : undefined}
                    unsavedResetToken={unsavedResetTokens.teepublic}
                    uploadedImages={teepublicImages}
                    userId={user?.id || ""}
                    isWorkspaceLocked={teepublicLocked}
                    onLockedAction={handleLockedPaidFeature}
                  />
                  </div>
                )}
                <div hidden={editorPlatform === "teepublic" && editorKinds.teepublic === "design"}>
                  <>
                    <TeePublicDesignManager
                      designs={teepublicDesigns}
                      uploadedImages={teepublicImages}
                      onDesignsChange={setTeepublicDesignsCached}
                      onImportClick={() => teepublicLocked ? handleLockedPaidFeature() : handleTabChange("import")}
                      onUploadImagesClick={() => teepublicLocked ? handleLockedPaidFeature() : setShowImagesPanel((c) => !c)}
                      onImagesUploaded={() => refreshAfterUpload("teepublic", "images-uploaded")}
                      onDesignsCopied={handleDesignsCopied}
                      onRefreshFromBackend={() => refreshDesigns({ force: true, marketplaces: ["teepublic"], reason: "design-mutation" })}
                      onEditDesign={(index, designId) => handleOpenEditor("teepublic", "design", index, designId)}
                      syncNotice={syncNotice("teepublic")}
                      editorMode={editorPlatform === "teepublic"}
                      editorKind={editorKinds.teepublic}
                      onEditorOpen={(kind) => handleOpenEditor("teepublic", kind)}
                      onBackToDesigns={() => handleBackToDesigns("teepublic")}
                      saveBeforeLeaveRef={teePublicCreateSave}
                      onUnsavedChangesChange={editorKinds.teepublic !== "design" ? (dirty) => setPlatformUnsaved("teepublic", dirty) : undefined}
                      unsavedResetToken={unsavedResetTokens.teepublic}
                      designsLoaded={hasLoadedDesigns.current}
                      userId={user?.id || ""}
                      isLoading={isLoadingDesigns}
                      isWorkspaceLocked={teepublicLocked}
                      onLockedAction={handleLockedPaidFeature}
                    />
                    {editorPlatform !== "teepublic" && showImagesPanel && <ImageGrid marketplace="teepublic" designs={teepublicDesigns} uploadedImages={teepublicImages} onImagesUploaded={() => refreshAfterUpload("teepublic", "images-uploaded")} userId={user?.id || ""} isWorkspaceLocked={teepublicLocked} onLockedAction={handleLockedPaidFeature} />}
                  </>
                </div>
              </>
            )}
          </div>
        )}

        {/* Billing */}
        {activeRoute === "billing" && (
          <BillingSubscriptionsPage
            initialSubscription={subscriptionSummary}
            initialPlatformAccess={platformAccess}
          />
        )}

        {activeRoute === "affiliate" && <AffiliatePage />}

        {activeRoute === "admin" && <AdminAffiliatePage isAdmin={isAdmin} initialSection="overview" />}
        {activeRoute === "admin-affiliates" && <AdminAffiliatePage isAdmin={isAdmin} initialSection="affiliates" />}

        {/* Profile */}
        {activeRoute === "profile" && (
          <ProfilePage onSignOut={handleSignOut} />
        )}
      </main>
      </div>
      <DesignRetentionNotice open={retentionNoticeOpen} onAcknowledge={acknowledgeRetentionNotice} />
      <UnsavedChangesModal
        open={unsavedPrompt.open}
        onSave={() => {
          const handler = unsavedPrompt.platform === "redbubble" ? redbubbleSave
            : editorKinds.teepublic === "design" ? teePublicSave : teePublicCreateSave;
          return handler.current?.();
        }}
        onStay={stayOnUnsavedEditor}
        onLeave={leaveUnsavedEditor}
      />
    </>
  );
}
