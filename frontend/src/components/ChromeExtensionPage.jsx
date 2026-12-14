import { CHROME_WEB_STORE_URL } from "../config";
import { useSeo } from "../utils/useSeo";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import "./extension-page.css";

export const canonicalPath = "/chrome-extension";
export const canonicalUrl = "https://podpilot.space" + canonicalPath;
export const seoTitle = "PodPilot Chrome Extension for Redbubble & TeePublic";
export const seoDescription = "Queue designs in PodPilot and fill Redbubble and TeePublic upload forms in Chrome. See how each marketplace works and check extension availability.";
export const schemaGraph = [
  {
    "@type": "WebPage",
    "@id": canonicalUrl + "#webpage",
    url: canonicalUrl,
    name: seoTitle,
    description: seoDescription,
    mainEntity: { "@id": canonicalUrl + "#extension" },
  },
  {
    "@type": "SoftwareApplication",
    "@id": canonicalUrl + "#extension",
    name: "PodPilot - Redbubble & TeePublic Uploader",
    applicationCategory: "BrowserApplication",
    softwareRequirements: "Google Chrome",
    url: canonicalUrl,
    publisher: { "@id": "https://podpilot.space/#organization" },
  },
];

const pageSchema = [
  { "@type": "Organization", "@id": "https://podpilot.space/#organization", name: "PodPilot", url: "https://podpilot.space/" },
  ...schemaGraph,
];

export default function ChromeExtensionPage() {
  useSeo({ title: seoTitle, description: seoDescription, canonical: canonicalPath, jsonLd: pageSchema });

  return (
    <div className="landing-page">
      <PublicHeader activePath={canonicalPath} />
      <main className="landing-container extension-page">
        <header className="extension-intro">
          <img src="/brand/podpilot-icon.png" width="56" height="56" alt="" />
          <h1>PodPilot Chrome extension for Redbubble &amp; TeePublic</h1>
          <p>Prepare your print-on-demand listings in PodPilot, then use the extension to upload designs and fill in saved titles, descriptions, and tags in Chrome.</p>
          <div className="extension-actions">
            <a className="landing-btn landing-btn-primary" href={CHROME_WEB_STORE_URL}>Check Chrome Web Store availability</a>
            <a href="/contact">Contact support</a>
          </div>
          <p className="extension-note">The extension is currently unavailable for new installs. When the listing is available, choose Add to Chrome from the store page.</p>
        </header>

        <div className="extension-platforms">
          <section>
            <h2>Redbubble uploads</h2>
            <p>Queue prepared designs and apply their saved listing details in Redbubble's upload editor.</p>
            <a href="/redbubble-automation-tool">Explore the Redbubble upload workflow</a>
          </section>
          <section>
            <h2>TeePublic uploads</h2>
            <p>Use a separate TeePublic queue to apply saved titles, descriptions, and main and supporting tags in the marketplace uploader.</p>
            <a href="/teepublic-automation-tool">Explore the TeePublic upload workflow</a>
          </section>
        </div>

        <section className="extension-setup">
          <h2>From design files to upload queues</h2>
          <ol>
            <li>Add designs and listing details in the PodPilot dashboard. You can <a href="/blog/prepare-excel-metadata-for-pod-uploads">import spreadsheet metadata</a> or draft copy with the <a href="/ai-listing-generator">AI listing generator</a>.</li>
            <li>Sign in to PodPilot and the marketplace you want to use in the same Chrome browser.</li>
            <li>Start the relevant upload queue and check your listings and marketplace settings.</li>
          </ol>
          <p>Choosing a setup? <a href="/blog/browser-extension-vs-desktop-pod-upload-tools">Compare browser extensions and desktop upload tools</a>.</p>
          <p>Uploads require a PodPilot account with upload access. <a href="/help">See the setup and troubleshooting FAQs</a> or <a href="/pricing">view plans</a>.</p>
          <p>PodPilot is independent software. Redbubble and TeePublic do not endorse or operate it.</p>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
