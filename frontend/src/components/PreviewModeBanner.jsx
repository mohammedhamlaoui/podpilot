import Icon from "./Icon";
import { getPricingUrl } from "../lib/subscriptionAccess";

export default function PreviewModeBanner() {
  const pricingUrl = getPricingUrl();

  return (
    <section className="pp-preview-banner" aria-label="Preview mode">
      <div className="pp-preview-banner-icon" aria-hidden="true">
        <Icon name="lock" />
      </div>
      <div className="pp-preview-banner-copy">
        <strong>Choose a plan to start uploading</strong>
        <span>You can explore your dashboard for free. A subscription is required to automate uploads to Redbubble or TeePublic.</span>
      </div>
      <div className="pp-preview-banner-actions">
        <a className="primary-button" href={pricingUrl}>
          Choose your plan
        </a>
      </div>
    </section>
  );
}
