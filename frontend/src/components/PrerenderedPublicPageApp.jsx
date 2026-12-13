import { SiteTheme } from "./ThemeToggle";
import { readConsent } from "../lib/consent";
import { useEffect, useState } from "react";
import { AuthProvider } from "../auth/AuthContext";
import AffiliateReferralTracker from "./AffiliateReferralTracker";
import AffiliateProgramPage from "./AffiliateProgramPage";
import ChromeExtensionPage, { canonicalPath as extensionPath } from "./ChromeExtensionPage";
import AppErrorBoundary from "./AppErrorBoundary";
import RedbubbleAutomationToolPage from "./RedbubbleAutomationToolPage";
import TeePublicAutomationToolPage from "./TeePublicAutomationToolPage";
import WhatsAppFloatingButton from "./WhatsAppFloatingButton";

import ListingDoctor from "./ListingDoctor";

const publicPages = {
  "/listing-doctor": ListingDoctor,
  [extensionPath]: ChromeExtensionPage,
  "/affiliate-program": AffiliateProgramPage,
  "/redbubble-automation-tool": RedbubbleAutomationToolPage,
  "/teepublic-automation-tool": TeePublicAutomationToolPage,
};

export const PRERENDERED_PUBLIC_ROUTES = Object.keys(publicPages);

export default function PrerenderedPublicPageApp({ route }) {
  const [theme, setTheme] = useState("light");
  const PublicPage = publicPages[route] || RedbubbleAutomationToolPage;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const savedTheme = (readConsent()?.preferences ? localStorage.getItem("rb-theme") : null);
    if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (readConsent()?.preferences) localStorage.setItem("rb-theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.remove("theme-light", "theme-dark");
    document.documentElement.classList.add(`theme-${theme}`);
    document.body.classList.remove("theme-light", "theme-dark");
    document.body.classList.add(`theme-${theme}`);
  }, [ready, theme]);

  return (
    <AppErrorBoundary>
      <AuthProvider>
        <AffiliateReferralTracker />
        <SiteTheme.Provider value={{theme, setTheme}}>
          <PublicPage theme={theme} setTheme={setTheme} />
        </SiteTheme.Provider>
        <WhatsAppFloatingButton />
      </AuthProvider>
    </AppErrorBoundary>
  );
}
