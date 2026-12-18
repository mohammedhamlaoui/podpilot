import ToolGuide from "./components/ToolGuide";
import { guidePaths } from "./content/toolGuides";
import LandingPage from "./components/LandingPage";
import React from "react";
import { renderToString } from "react-dom/server";
import PrerenderedPublicPageApp from "./components/PrerenderedPublicPageApp";
import { SeoSnapshotContext } from "./utils/useSeo";
import { AuthProvider } from "./auth/AuthContext";
import PricingPage from "./components/PricingPage";
import BlogPage from "./components/BlogPage";
import ContactPage from "./components/ContactPage";
import HelpCenterPage from "./components/HelpCenterPage";
import FounderPage from "./components/FounderPage";
import SecurityPage from "./components/SecurityPage";
import PrivacyPolicyPage from "./components/PrivacyPolicyPage";
import TermsOfServicePage from "./components/TermsOfServicePage";
import RefundPolicyPage from "./components/RefundPolicyPage";
import ComparisonPage from "./components/ComparisonPage";
import {
  canonicalPath as affiliateCanonicalPath,
  canonicalUrl as affiliateCanonicalUrl,
  schemaGraph as affiliateSchemaGraph,
  seoDescription as affiliateSeoDescription,
  seoTitle as affiliateSeoTitle,
} from "./components/AffiliateProgramPage";
import {
  canonicalPath as redbubbleCanonicalPath,
  canonicalUrl as redbubbleCanonicalUrl,
  schemaGraph as redbubbleSchemaGraph,
  seoDescription as redbubbleSeoDescription,
  seoTitle as redbubbleSeoTitle,
} from "./components/RedbubbleAutomationToolPage";
import {
  canonicalPath as teePublicCanonicalPath,
  canonicalUrl as teePublicCanonicalUrl,
  schemaGraph as teePublicSchemaGraph,
  seoDescription as teePublicSeoDescription,
  seoTitle as teePublicSeoTitle,
} from "./components/TeePublicAutomationToolPage";

import { canonicalPath as extensionPath, canonicalUrl as extensionUrl, schemaGraph as extensionSchema, seoDescription as extensionDescription, seoTitle as extensionTitle } from "./components/ChromeExtensionPage";

import { doctorMeta } from "./components/ListingDoctor";

export const routeMetadata = {
  "/listing-doctor": doctorMeta,
  [extensionPath]: {
    canonicalUrl: extensionUrl,
    schemaGraph: extensionSchema,
    seoDescription: extensionDescription,
    seoTitle: extensionTitle,
  },
  [redbubbleCanonicalPath]: {
    canonicalPath: redbubbleCanonicalPath,
    canonicalUrl: redbubbleCanonicalUrl,
    schemaGraph: redbubbleSchemaGraph,
    seoDescription: redbubbleSeoDescription,
    seoTitle: redbubbleSeoTitle,
  },
  [teePublicCanonicalPath]: {
    canonicalPath: teePublicCanonicalPath,
    canonicalUrl: teePublicCanonicalUrl,
    schemaGraph: teePublicSchemaGraph,
    seoDescription: teePublicSeoDescription,
    seoTitle: teePublicSeoTitle,
  },
  [affiliateCanonicalPath]: {
    canonicalPath: affiliateCanonicalPath,
    canonicalUrl: affiliateCanonicalUrl,
    schemaGraph: affiliateSchemaGraph,
    seoDescription: affiliateSeoDescription,
    seoTitle: affiliateSeoTitle,
  },
};

export function render(pathname) {
  if (!routeMetadata[pathname]) {
    throw new Error(`No prerender app configured for ${pathname}`);
  }

  return renderToString(
    <React.StrictMode>
      <PrerenderedPublicPageApp route={pathname} />
    </React.StrictMode>,
  );
}

const publicPages = {
  ...Object.fromEntries(guidePaths.map(path => [path, ToolGuide])),
  "/": LandingPage,
  "/pricing": PricingPage,
  "/help": HelpCenterPage,
  "/help-center": HelpCenterPage,
  "/contact": ContactPage,
  "/founder": FounderPage,
  "/who-is-behind-this-tool": FounderPage,
  "/security": SecurityPage,
  "/privacy": PrivacyPolicyPage,
  "/privacy-policy": PrivacyPolicyPage,
  "/terms": TermsOfServicePage,
  "/terms-of-service": TermsOfServicePage,
  "/refund-policy": RefundPolicyPage,
  "/compare/podpilot-vs-merchghost-vs-merchtitans": ComparisonPage,
};

const aliases = {
  "/ai-listing-generator": "ai-listing-generator-for-print-on-demand",
  "/redbubble-upload-automation": "redbubble-upload-automation",
  "/teepublic-upload-automation": "teepublic-upload-automation",
};

export function snapshot(pathname) {
  const slug = aliases[pathname] || (pathname.startsWith("/blog/") ? pathname.slice(6) : "");
  const Component = publicPages[pathname] || ((pathname === "/blog" || slug) ? BlogPage : null);
  if (!Component) throw new Error(`No public snapshot configured for ${pathname}`);
  let metadata;
  const markup = renderToString(
    <SeoSnapshotContext.Provider value={(value) => { metadata = value; }}>
      <AuthProvider>
        <Component guidePath={pathname} theme="light" setTheme={() => {}} slug={slug} canonicalPath={aliases[pathname] ? pathname : undefined} />
      </AuthProvider>
    </SeoSnapshotContext.Provider>,
  );
  if (!metadata?.seoDescription || metadata.noindex || !/<h1(?:\s|>)/i.test(markup)) {
    throw new Error(`Missing indexable content for ${pathname}`);
  }
  return { ...metadata, markup };
}
