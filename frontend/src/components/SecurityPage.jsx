import { LockKeyhole, ShieldCheck, Server, Key, EyeOff, ShieldAlert } from "lucide-react";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import { useSeo } from "../utils/useSeo";

const securitySections = [
  {
    title: "1. Browser-Based Automation Architecture",
    body: [
      "PodPilot helps fill out upload forms in your browser while you are signed in to the marketplace.",
      "Your marketplace session stays in your browser.",
    ],
  },
  {
    title: "2. Zero Marketplace Password Storage",
    body: [
      "We believe that your login credentials belong solely to you. PodPilot does NOT ask for, collect, or store your passwords for Redbubble or TeePublic.",
      "You log into print-on-demand marketplaces yourself directly, keeping your credentials securely stored in your own browser's password manager or key vault.",
    ],
  },
  {
    title: "3. Enterprise-Grade Session Security",
    body: [
      "PodPilot checks your sign-in session before granting access to your workspace.",
      "Your browser and the extension use HTTPS to communicate with PodPilot.",
    ],
  },
  {
    title: "4. Secure Payments & Merchant Privacy",
    body: [
      "A payment provider handles subscription checkout and billing.",
      "PodPilot does not store your full card number.",
    ],
  },
  {
    title: "5. Private Design Storage & Automatic Deletion",
    body: [
      "Your designs and spreadsheet data are linked to your account. Access to these files is restricted.",
      "You maintain absolute copyright ownership of your print-on-demand designs. You can request a permanent purge of all files and account logs from our databases at any time by contacting support.",
    ],
  },
  {
    title: "6. Debug Logs and Audit Trails",
    body: [
      "We maintain minimal transaction logs, strictly utilized to troubleshoot extension upload errors and count daily AI listing tokens. We do not inspect design contents, nor do we track listing metrics unrelated to error prevention.",
    ],
  },
  {
    title: "7. Vulnerability Disclosure SLA",
    body: [
      "We welcome audit reports and bug disclosures from independent security researchers. If you identify a vulnerability in our dashboard, extension communication, or backend routers, please email us directly at support@podpilot.space.",
      "We are committed to reviewing security reports and coordinating swift patches within 48 hours of notification.",
    ],
  },
];

export default function SecurityPage() {
  useSeo({
    title: "Security Practices - PodPilot",
    description: "Learn how PodPilot protects your account, design assets, and data. Browser-native uploads, zero marketplace password storage, and secure cloud infrastructure.",
    canonical: "/security",
  });
  return (
    <main className="landing-page privacy-page">
      <PublicHeader />

      <section className="privacy-hero">
        <div className="landing-container privacy-hero-inner">
          <div className="contact-kicker privacy-kicker">
            <ShieldCheck size={16} strokeWidth={2.2} style={{ color: "#7C3AED" }} />
            <span>Platform Security</span>
          </div>
          <h1>Security Practices</h1>
          <p>Learn how PodPilot keeps your credentials, designs, and workflow safe.</p>
        </div>
      </section>

      <section className="privacy-section" style={{ padding: "40px 0 80px 0" }}>
        <div className="landing-container privacy-layout">
          <aside className="privacy-summary-card">
            <LockKeyhole size={22} strokeWidth={2.1} style={{ color: "#7C3AED" }} />
            <h2>Secure Workflow</h2>
            <p>
              By executing uploads natively through your own browser session, PodPilot completely eliminates marketplace password storage and account takeover risks.
            </p>
            <a href="mailto:support@podpilot.space" style={{ color: "#7C3AED", fontWeight: 600 }}>support@podpilot.space</a>
          </aside>

          <article className="privacy-policy-card">
            <div className="security-icon-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.5rem", marginBottom: "3rem" }}>
              <div style={{ background: "rgba(124, 58, 237, 0.03)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(124, 58, 237, 0.08)" }}>
                <EyeOff size={24} style={{ color: "#7C3AED", marginBottom: "0.5rem" }} />
                <h3 style={{ fontWeight: 600, fontSize: "1.1rem", marginBottom: "0.25rem" }}>Marketplace passwords</h3>
                <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.8, lineHeight: 1.4 }}>We never ask for your Redbubble or TeePublic password.</p>
              </div>
              <div style={{ background: "rgba(124, 58, 237, 0.03)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(124, 58, 237, 0.08)" }}>
                <Key size={24} style={{ color: "#7C3AED", marginBottom: "0.5rem" }} />
                <h3 style={{ fontWeight: 600, fontSize: "1.1rem", marginBottom: "0.25rem" }}>Secure Session Auth</h3>
                <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.8, lineHeight: 1.4 }}>Your session identifies you when you open your workspace.</p>
              </div>
              <div style={{ background: "rgba(124, 58, 237, 0.03)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(124, 58, 237, 0.08)" }}>
                <Server size={24} style={{ color: "#7C3AED", marginBottom: "0.5rem" }} />
                <h3 style={{ fontWeight: 600, fontSize: "1.1rem", marginBottom: "0.25rem" }}>Protected Storage</h3>
                <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.8, lineHeight: 1.4 }}>Your uploaded files are private to your workspace.</p>
              </div>
              <div style={{ background: "rgba(124, 58, 237, 0.03)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(124, 58, 237, 0.08)" }}>
                <ShieldAlert size={24} style={{ color: "#7C3AED", marginBottom: "0.5rem" }} />
                <h3 style={{ fontWeight: 600, fontSize: "1.1rem", marginBottom: "0.25rem" }}>Merchant Privacy</h3>
                <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.8, lineHeight: 1.4 }}>Your payment details go directly to the payment provider.</p>
              </div>
            </div>

            {securitySections.map((section) => (
              <section className="privacy-policy-block" key={section.title} style={{ marginBottom: "2rem" }}>
                <h2 style={{ fontSize: "1.5rem", color: "inherit", fontWeight: 700, marginBottom: "1rem" }}>{section.title}</h2>
                {section.body?.map((paragraph, index) => (
                  <p key={index} style={{ fontSize: "0.95rem", opacity: 0.85, lineHeight: 1.6, marginBottom: "1rem" }}>{paragraph}</p>
                ))}
                {section.bullets ? (
                  <ul style={{ paddingLeft: "1.5rem", marginBottom: "1rem", listStyleType: "disc" }}>
                    {section.bullets.map((item, index) => (
                      <li key={index} style={{ fontSize: "0.95rem", opacity: 0.85, lineHeight: 1.6, marginBottom: "0.5rem" }}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </article>
        </div>
      </section>

      <PublicFooter />
    </main>
  );
}
