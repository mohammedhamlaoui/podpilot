import { ArrowRight, Puzzle, ExternalLink, Shirt, Sticker } from "lucide-react";
import PartyPilot from "./PartyPilot";
import { CHROME_WEB_STORE_URL } from "../config";
import { useSeo } from "../utils/useSeo";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import "./extension-page.css";

export const canonicalPath = "/chrome-extension";
export const canonicalUrl = "https://podpilot.space" + canonicalPath;
export const seoTitle = "PodPilot Chrome Extension for Redbubble & TeePublic";
export const seoDescription = "Add PodPilot to Chrome to upload designs to Redbubble and TeePublic with saved titles, descriptions, and tags from your dashboard.";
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
    installUrl: CHROME_WEB_STORE_URL,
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
          <PartyPilot />
          <h1>PodPilot for Chrome<span> is ready for takeoff!</span></h1>
          <p>Save your titles, descriptions and tags in PodPilot. The extension fills them in as you upload designs to Redbubble and TeePublic.</p>
          <div className="extension-actions">
            <a className="landing-btn landing-btn-primary" href={CHROME_WEB_STORE_URL}>
              <Puzzle size={21} aria-hidden="true" /> Add to Chrome <ExternalLink size={16} aria-hidden="true" />
            </a>
            <a href="#setup">How to get started <ArrowRight size={17} aria-hidden="true" /></a>
          </div>
          <p className="extension-note">Available now on the Chrome Web Store. Uploads require a <a href="/pricing">PodPilot plan with upload access</a>.</p>
        </header>

        <div className="extension-platforms">
          <section>
            <Sticker aria-hidden="true" />
            <h2>Redbubble uploads</h2>
            <p>Choose your designs in the queue. PodPilot brings your artwork and saved listing details into the Redbubble editor.</p>
            <a href="/redbubble-automation-tool">See how Redbubble uploads work <ArrowRight size={17} aria-hidden="true" /></a>
          </section>
          <section>
            <Shirt aria-hidden="true" />
            <h2>TeePublic uploads</h2>
            <p>Keep a separate TeePublic queue with titles, descriptions, main tags and supporting tags ready for each design.</p>
            <a href="/teepublic-automation-tool">See how TeePublic uploads work <ArrowRight size={17} aria-hidden="true" /></a>
          </section>
        </div>

        <section className="extension-setup" id="setup">
          <h2>Ready for your first upload?</h2>
          <ol>
            <li>Choose <strong>Add to Chrome</strong> in the Chrome Web Store, confirm the installation and pin PodPilot to your toolbar.</li>
            <li>Add designs and listing details in the PodPilot dashboard. You can <a href="/blog/prepare-excel-metadata-for-pod-uploads">import spreadsheet metadata</a> or draft copy with the <a href="/ai-listing-generator">AI listing generator</a>.</li>
            <li>Sign in to PodPilot and the marketplace you want to use in the same Chrome browser.</li>
            <li>Start the relevant upload queue and check your listings and marketplace settings.</li>
          </ol>
          <p>Choosing a setup? <a href="/blog/browser-extension-vs-desktop-pod-upload-tools">Compare browser extensions and desktop upload tools</a>.</p>
          <p>Need a hand? <a href="/help#install-extension">Read the setup guide</a> or <a href="/contact">contact support</a>.</p>
          <p>PodPilot is independent software. Redbubble and TeePublic do not endorse or operate it.</p>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
