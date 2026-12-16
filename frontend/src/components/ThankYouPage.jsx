import { Pin, LogIn, Images, Rocket, HelpCircle, Download, ArrowRight, ExternalLink } from "lucide-react";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import { useSeo } from "../utils/useSeo";

import "./thank-you.css";

function PartyPilot() {
  return (
    <svg className="party-pilot" viewBox="0 0 360 170" aria-hidden="true">
      <ellipse cx="180" cy="159" rx="43" ry="5" fill="#9260ed" opacity=".19" />
      <g fill="#ffc34a">
        <path id="pilot-star" d="M75 41q2 15 15 17-13 2-15 17-2-15-15-17 13-2 15-17" />
        <use href="#pilot-star" x="202" y="46" />
        <use href="#pilot-star" transform="translate(192 2) scale(.6)" />
      </g>
      <g fill="none" strokeWidth="5" strokeLinecap="round">
        <path stroke="#9163fb" d="M39 101l8-5m57-72 4 9m193 32 9-6" />
        <path stroke="#ff79a9" d="M75 124q12-19 16-6t13-5m151-61q10 3 10-7t13-5" />
        <path stroke="#36c8af" d="M112 78l-6-4m146 58-5-6M42 54v1m270 54v1" />
      </g>
      <g className="pilot-bounce" stroke="#5422ad" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
        <path fill="#fff" d="M131 93a49 49 0 0 1 98 0v42q0 17-16 7l-9-6q-6-4-13 3-11 13-22 0-7-7-13-3l-9 6q-16 10-16-7Z"/>
        <path fill="#e6d9ff" stroke="none" d="M216 65q11 13 11 30v39q1 14-11 7l-11-7q-8-5-16 4-9 10-18 0-9-9-16-4l-10 6q-10 7-11-3 87 1 82-72"/>
        <path fill="#fff" d="M137 110c-27-4-26-35-5-19l7 6m84 12c28-6 28-36 6-20l-7 7"/>
        <g fill="#301455" stroke="none">
          <ellipse cx="162" cy="88" rx="5" ry="8"/>
          <ellipse cx="198" cy="88" rx="5" ry="8"/>
          <path fill="#ff9fbd" d="M146 101a8 4 0 1 0 16 0 8 4 0 1 0-16 0m52 0a8 4 0 1 0 16 0 8 4 0 1 0-16 0"/>
        </g>
        <path d="M173 98q7 10 14 0" fill="none" />
        <path fill="#9656ff" d="M136 17l3 49q23-2 43-20Z"/>
        <path stroke="#ffbbda" strokeWidth="7" d="M141 36l10-4m-9 20 22-10"/>
        <circle cx="136" cy="17" r="8" fill="#ffcc4b"/>
      </g>
    </svg>
  );
}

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
                  <span>Chrome Extension Availability</span>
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
