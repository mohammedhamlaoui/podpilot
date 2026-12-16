import { Pin, LogIn, Images, Rocket, HelpCircle, Download, ArrowRight, ExternalLink } from "lucide-react";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import { useSeo } from "../utils/useSeo";

import "./thank-you.css";

import PartyPilot from "./PartyPilot";

export default function ThankYouPage() {
  useSeo({
    title: "Thank You & Extension Setup - PodPilot",
    description: "Follow these quick onboarding steps to connect your dashboard and start uploading designs to Redbubble and TeePublic with the PodPilot browser extension.",
    canonical: "/thank-you"
  });

  return (
    <main className="landing-page thank-you-page-root">
      <PublicHeader />

      <section className="thank-you-hero">
        <div className="landing-container thank-you-hero-inner">
          <PartyPilot />
          <h1>Welcome aboard, <span>Pilot!</span></h1>
          <p className="thank-you-subtitle">
            Thanks for installing PodPilot! Let’s get your first design ready for Redbubble or TeePublic.
          </p>

          <div className="thank-you-hero-ctas">
            <a href="/dashboard" className="landing-btn landing-btn-primary thank-you-primary-btn">
              <span>Open Dashboard</span>
              <ArrowRight size={18} />
            </a>
            <a href="/help#install-extension" className="landing-btn landing-btn-outline">
              <span>View Setup Guide</span>
            </a>
          </div>
        </div>
      </section>

      <section className="thank-you-steps-section">
        <div className="landing-container">
          <div className="thank-you-section-header">
            <h2>Your first upload in 4 steps</h2>
          </div>

          <div className="thank-you-steps-grid">
            <div className="thank-you-step-card">
              <div className="thank-you-step-number">1</div>
              <div className="thank-you-step-icon-wrap">
                <Pin size={24} className="thank-you-step-icon" />
              </div>
              <h3>Pin the extension</h3>
              <p>Open the extensions menu in your browser and pin PodPilot to the toolbar.</p>
            </div>

            <div className="thank-you-step-card">
              <div className="thank-you-step-number">2</div>
              <div className="thank-you-step-icon-wrap">
                <LogIn size={24} className="thank-you-step-icon" />
              </div>
              <h3>Sign in</h3>
              <p>Use the same PodPilot account you used on the dashboard.</p>
            </div>

            <div className="thank-you-step-card">
              <div className="thank-you-step-number">3</div>
              <div className="thank-you-step-icon-wrap">
                <Images size={24} className="thank-you-step-icon" />
              </div>
              <h3>Prepare your designs</h3>
              <p>Import your artwork, add a title and tags, then check your product settings.</p>
            </div>

            <div className="thank-you-step-card">
              <div className="thank-you-step-number">4</div>
              <div className="thank-you-step-icon-wrap">
                <Rocket size={24} className="thank-you-step-icon" />
              </div>
              <h3>Time for takeoff!</h3>
              <p>Open Redbubble or TeePublic, select your designs in PodPilot and click Upload.</p>
            </div>
          </div>

          <div className="thank-you-resources-grid">
            <div className="thank-you-help-box">
              <div className="thank-you-help-header">
                <HelpCircle size={20} className="thank-you-help-icon" />
                <h3>Need help?</h3>
              </div>
              <p>
                If the extension does not detect your designs, refresh the dashboard, reload the extension, or open the upload page again.
              </p>
            </div>

            <div className="thank-you-quick-links">
              <h3>Quick Actions</h3>
              <div className="thank-you-actions-list">
                <a href="/redbubble" className="thank-you-action-link">
                  <span>Go to Redbubble Manager</span>
                  <ArrowRight size={16} />
                </a>
                <a href="/teepublic" className="thank-you-action-link">
                  <span>Go to TeePublic Manager</span>
                  <ArrowRight size={16} />
                </a>
                <a 
                  href="/chrome-extension"
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="thank-you-action-link thank-you-download-link"
                >
                  <Download size={16} />
                  <span>View Chrome Extension</span>
                  <ExternalLink size={14} style={{ marginLeft: "auto", opacity: 0.6 }} />
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <PublicFooter />
    </main>
  );
}
