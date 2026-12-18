import PlanChange from "./PlanChange";
import { planDestination } from "../lib/checkoutReturn";
import { pageTrail } from "../utils/pageTrail";
import { useEffect, useState } from "react";
import { CloudUpload, Sparkles, Tags, Stethoscope, Copyright, ScanSearch, TrendingUp, Clock3, CheckCircle2, ShieldCheck, ArrowRight, Info, WandSparkles, Gift, LockKeyhole } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import Icon from "./Icon";
import { openPaddleCheckout, isPaddleConfigured } from "../lib/paddle";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import { useSeo } from "../utils/useSeo";
import { getCheckoutConfig, getMySubscription } from "../api/client";
import { SUBSCRIPTION_PRICES, formatUsd } from "../config/commercial";

function UploadTimeEstimate() {
  const [designs, setDesigns] = useState(30);
  const [minutes, setMinutes] = useState(5);
  const total = designs * minutes * 4;
  return (
    <aside className="upload-estimate" aria-label="Manual upload time calculator">
      <div>
        <h3><Clock3 size={20} aria-hidden="true" /> How much time goes into uploads?</h3>
        <div className="estimate-controls">
          <label>Designs per week <b>{designs}</b>
            <input type="range" min="1" max="100" value={designs} onChange={e => setDesigns(Number(e.target.value))} />
          </label>
          <label>Minutes per design <b>{minutes}</b>
            <input type="range" min="1" max="30" value={minutes} onChange={e => setMinutes(Number(e.target.value))} />
          </label>
        </div>
      </div>
      <div className="estimate-result">
        <output aria-live="polite">{Math.floor(total / 60)}h {total % 60}m</output>
        <small>Manual work over 4 weeks on one marketplace</small>
        <p>Prepare listings in batches, review the details, then let PodPilot handle repetitive upload steps.</p>
        <a href="/listing-doctor">Try a free listing check <ArrowRight size={16} aria-hidden="true" /></a>
      </div>
    </aside>
  );
}

const doctorLabel = "Listing Doctor SEO review";

function FeatureInfo({ planId, feature: { id: key, icon: SymbolIcon, label, description } }) {
  const [open, setOpen] = useState(false);
  const id = `${key}-info-${planId}`;
  return (
    <button
      type="button"
      className="pricing-feature-info"
      aria-label={key === "doctor" ? "How Listing Doctor works" : `About ${label}`}
      aria-describedby={id}
      aria-expanded={open}
      onPointerEnter={e => { if (e.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={e => { if (e.pointerType === "mouse") setOpen(false); }}
      onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setOpen(true); }}
      onBlur={() => setOpen(false)}
      onClick={e => {
        e.currentTarget.focus();
        if (e.nativeEvent.pointerType === "mouse") setOpen(true);
        else setOpen(!open);
      }}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
    >
      <SymbolIcon size={16} aria-hidden="true" />
      <span role="tooltip" id={id} hidden={!open}>
        {description}
      </span>
    </button>
  );
}

function uploadFeature(platform) {
  return {
    id: "uploads", icon: CloudUpload, label: `Unlimited automated uploads to ${platform}`,
    description: `Prepare your designs in PodPilot, then use the Chrome extension to fill upload forms on ${platform}. Marketplace limits still apply.`,
  };
}

function creditsFeature(count) {
  return {
    id: "credits", icon: Sparkles, label: `${count} AI credits per day`,
    description: `You get ${count} credits each day to use with PodPilot’s AI tools, including listing generation.`,
  };
}

const sharedListingFeatures = [
  {
    id: "listing", icon: Tags, label: "AI-generated titles, tags & descriptions",
    description: "Generate a draft title, tags and description from your design. Review and edit the details before uploading.",
  },
  {
    id: "doctor", icon: Stethoscope, label: doctorLabel,
    description: "Listing Doctor reviews your title, tags and description, then suggests keywords that match what shoppers search for. Better SEO can help more buyers find your designs and improve your chances of a sale.",
  },
  {
    id: "copyright", icon: Copyright, label: "AI copyright review",
    description: "Flag possible copyright concerns in your design for review. This check cannot confirm permission to use artwork.",
  },
  {
    id: "trademark", icon: ScanSearch, label: "Trademark checks",
    description: "See which listing terms match trademark records. Select a highlighted term to review the record at the USPTO.",
  },
  {
    id: "pod-trends", icon: TrendingUp, label: "POD Trends",
    description: "Explore trending US searches and their sources to find ideas for your next design. POD Trends is also available on the free plan.",
  },
];

const pricingPlans = [
  {
    name: "Redbubble",
    planId: "redbubble",
    details: [
      uploadFeature("Redbubble"),
      creditsFeature(50),
      ...sharedListingFeatures,
    ],
  },
  {
    name: "Redbubble + TeePublic",
    planId: "all_platforms",
    details: [
      uploadFeature("both platforms"),
      creditsFeature(100),
      ...sharedListingFeatures,
    ],
    featured: true,
  },
  {
    name: "TeePublic",
    planId: "teepublic",
    details: [
      uploadFeature("TeePublic"),
      creditsFeature(50),
      ...sharedListingFeatures,
    ],
  },
];

const faqs = [
  {
    question: "Which plan should I choose?",
    answer: "Choose Redbubble or TeePublic if you only upload to one marketplace. Choose Redbubble + TeePublic if you sell on both and want one workflow for both platforms, plus more daily AI credits.",
  },
  {
    question: "Do the plans limit uploads?",
    answer: "No. All plans include unlimited upload automation for the platforms included in your plan. PodPilot prepares the queue and helps fill the marketplace forms through your browser session.",
  },
  {
    question: "Can my team use one subscription?",
    answer: "Each subscription supports one active upload device at a time. You can switch devices when needed; starting on a new device disconnects upload control on the previous one.",
  },
  {
    question: "What does the browser extension do?",
    answer: "The extension helps upload prepared listings through your own Chrome or Brave browser session. PodPilot does not need your marketplace passwords.",
  },
  { question: "Is there a free trial?", answer: "No. New subscriptions are charged at checkout. You can choose monthly or annual billing before you pay." },
  { question: "Can I cancel anytime?", answer: "Yes. You can manage cancellation in your Paddle billing portal. Cancellation stops future renewal charges; current paid access continues until the period ends." },
  { question: "Does cancellation request a refund?", answer: "No. Cancellation and a refund request are separate actions. See the Refund Policy or contact support for a refund request." },
  { question: "What payment methods are supported?", answer: "Available payment methods are shown by Paddle at checkout and can vary by location and device." },
  { question: "Can I change plans?", answer: "Sign in, choose a plan and billing cycle, then review the amount due and your next bill before confirming. This option is available for eligible active Paddle subscriptions." },
  { question: "Are AI credits limited?", answer: "Redbubble and TeePublic plans each include 50 AI credits per day. The combined plan includes 100 per day. Optional one-time AI listing credit packs are sold separately." },
  { question: "What is the 7-day money-back guarantee?", answer: "For a first subscription purchase, request a refund within 7 days (168 hours) of the successful payment. Read the Refund Policy for the request process. This voluntary guarantee does not limit mandatory consumer rights." },
  { question: "How do I request a refund?", answer: "Email support@podpilot.space with your account email and Paddle receipt or contact Paddle buyer support. A cancellation alone does not submit a refund request." },
  { question: "What happens after the first 7 days?", answer: "The voluntary satisfaction guarantee ends, but applicable statutory withdrawal and refund rights and Paddle's refund procedures may still apply." },
  { question: "What happens after a refund?", answer: "Paddle processes approved refunds. Access linked to a fully refunded subscription ends when the related subscription is cancelled." },
];

function normalizeCountryCode(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const direct = raw.match(/^[A-Za-z]{2}$/);
  if (direct) return raw.toUpperCase();
  const localeRegion = raw.match(/[-_]([A-Za-z]{2})$/);
  return localeRegion ? localeRegion[1].toUpperCase() : "";
}

function countryCodeFromUser(user) {
  const metadata = user?.user_metadata || {};
  const appMetadata = user?.app_metadata || {};
  const candidates = [
    metadata.country_code,
    metadata.countryCode,
    metadata.country,
    metadata.billing_country,
    metadata.address_country,
    metadata.locale,
    appMetadata.country_code,
    appMetadata.countryCode,
    appMetadata.country,
  ];
  for (const candidate of candidates) {
    const country = normalizeCountryCode(candidate);
    if (country) return country;
  }
  return "";
}

const aiCreditPacks = [


  {
    id: "ai_credits_250",
    credits: 250,
    label: "250 AI Listing Credits",
    price: "$1.99",
    description: "One-time credits for AI titles, descriptions, and tags.",
  },
  {
    id: "ai_credits_500",
    credits: 500,
    label: "500 AI Listing Credits",
    price: "$2.99",
    badge: "Starter",
    description: "One-time credits for AI titles, descriptions, and tags.",
  },
  {
    id: "ai_credits_1000",
    credits: 1000,
    label: "1,000 AI Listing Credits",
    price: "$4.99",
    badge: "Popular",
    description: "One-time credits for AI titles, descriptions, and tags.",
  },
  {
    id: "ai_credits_2500",
    credits: 2500,
    label: "2,500 AI Listing Credits",
    price: "$11.99",
    description: "One-time credits for AI titles, descriptions, and tags.",
  },
  {
    id: "ai_credits_5000",
    credits: 5000,
    label: "5,000 AI Listing Credits",
    price: "$21.99",
    description: "One-time credits for AI titles, descriptions, and tags.",
  },
  {
    id: "ai_credits_10000",
    credits: 10000,
    label: "10,000 AI Listing Credits",
    price: "$39.99",
    badge: "Best Value",
    description: "One-time credits for AI titles, descriptions, and tags.",
  },
];

const visibleAiCreditPacks = aiCreditPacks.filter((pack) => [1000, 10000].includes(pack.credits));

function useLiveOffer(path) {
  const [data, setData] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const base = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
    const refresh = () => fetch(base + path, {signal:controller.signal,cache:"no-store"})
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setData(null); });
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus",refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus",refresh); };
  },[path]);
  return data;
}

function PricingOffer({ signedIn }) {
  const offer = useLiveOffer("/api/billing/combined-promo")?.offer;
  const [seconds, setSeconds] = useState(0);
  const offerCode = offer?.code;
  const offerEndsAt = Date.parse(offer?.ends_at);

  useEffect(() => {
    if (!offerCode || !Number.isFinite(offerEndsAt)) return;
    let timer;
    function update() {
      const remaining = Math.max(0, Math.ceil((offerEndsAt - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining > 0) timer = window.setTimeout(update, 1000);
    }
    update();
    return () => window.clearTimeout(timer);
  }, [offerCode, offerEndsAt]);

  if (!offerCode || !Number.isFinite(offerEndsAt) || seconds <= 0) return null;
  const units = [
    [Math.floor(seconds / 86400), "Days"],
    [Math.floor(seconds / 3600) % 24, "Hours"],
    [Math.floor(seconds / 60) % 60, "Min"],
    [seconds % 60, "Sec"],
  ];

  return (
    <aside className="pricing-offer" aria-label="Limited-time pricing offer">
      <time dateTime={new Date(offerEndsAt).toISOString()} aria-label={`Offer ends ${new Date(offerEndsAt).toUTCString()}`}>
        {units.map(([value, unit]) => (
          <span key={unit} aria-hidden="true"><b>{String(value).padStart(2, "0")}</b>{unit}</span>
        ))}
      </time>
      <span className="pricing-offer-code">Redbubble + TeePublic Annual · Code <code>{offerCode}</code></span>
      <a className="pricing-offer-badge" href={planDestination(signedIn, { plan: "all-platforms", billing: "annual", promo: offerCode })}>
        <span className="pricing-offer-limited">Limited time</span>
        <span className="pricing-offer-label">
          <Gift size={16} aria-hidden="true" />
          <strong>Buy 1 Year, Get 1 Year Free</strong>
          <ArrowRight size={14} aria-hidden="true" />
        </span>
        <span className="pricing-offer-eligibility">New users only</span>
      </a>
    </aside>
  );
}

export default function PricingPage({ theme, setTheme, subscriptionSummary }) {
  const [change, setChange] = useState(null);
  const [subscription, setSubscription] = useState(subscriptionSummary || null);
  const existing = subscription?.has_active_subscription || ["active", "past_due", "paused", "trialing"].includes(subscription?.status);
  const canChange = subscription?.status === "active" && !subscription.cancel_at_period_end;
  const offers = useLiveOffer("/api/billing/intro-offers");
  const [expiryTick, refreshExpiry] = useState(0);
  const now = Date.now();
  const introOffers = {};
  let nextExpiry = Infinity;
  for (const { planId } of existing ? [] : pricingPlans) {
    const offer = offers?.[planId];
    const end = Date.parse(offer?.ends_at);
    if (end > now && typeof offer.version === "string" && offer.version.trim() &&
        Number.isInteger(offer.cents) && offer.cents > 0 &&
        offer.cents < Math.round(SUBSCRIPTION_PRICES[planId].monthly * 100)) {
      introOffers[planId] = offer;
      nextExpiry = Math.min(nextExpiry, end);
    }
  }
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => refreshExpiry(value => value + 1),
      Math.min(2147483647, Math.max(0, nextExpiry - Date.now())));
    return () => window.clearTimeout(timer);
  }, [nextExpiry, expiryTick]);
  const [billingInterval, setBillingInterval] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("billing") === "monthly"
      ? "monthly" : "annual"
  );
  const [checkoutPlan, setCheckoutPlan] = useState(null);
  const [checkoutNotice, setCheckoutNotice] = useState(null);
  const [openFaq, setOpenFaq] = useState(0);

  useEffect(() => {
    if (subscriptionSummary) {
      setSubscription(subscriptionSummary);
    }
  }, [subscriptionSummary]);

  const auth = useAuth();
  const customerEmail = auth?.user?.email || "";
  const customerUserId = auth?.user?.id || "";
  const customerCountryCode = countryCodeFromUser(auth?.user);
  const isAuthenticated = Boolean(auth?.user);
  const paddleReady = isPaddleConfigured();

  useSeo({
    title: "PodPilot Pricing - Upload Automation for POD Sellers",
    description: "Choose a PodPilot plan for Redbubble and TeePublic upload automation, AI listing drafts, and print-on-demand workflow management.",
    canonical: "/pricing",
    jsonLd: [pageTrail("Pricing", "/pricing"), {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "@id": "https://podpilot.space/pricing#faq",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    }],
  });

  // Scroll to hash on load and hash change
  useEffect(() => {
    function scrollToHash() {
      if (window.location.hash) {
        const hash = window.location.hash;
        const element = document.querySelector(hash);
        if (element) {
          setTimeout(() => {
            element.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 150);
        }
      }
    }

    scrollToHash();

    window.addEventListener("hashchange", scrollToHash);
    return () => window.removeEventListener("hashchange", scrollToHash);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    let isMounted = true;
    getMySubscription()
      .then((value) => {
        if (isMounted) setSubscription(value);
      })
      .catch((error) => {
        if (isMounted) setCheckoutNotice({ type: "error", message: "Could not check your subscription. Refresh this page to try again." });
      });
    return () => {
      isMounted = false;
    };
  }, [isAuthenticated]);

  function dismissNotice() {
    setCheckoutNotice(null);
  }

  async function handleStartCheckout(planId, intro) {
    if (!planId || checkoutPlan) return;
    setCheckoutPlan(planId);
    
    // Use the public slug for the All Platforms checkout URL.
    const urlPlan = planId === "all_platforms" ? "all-platforms" : planId;
    window.location.assign(planDestination(isAuthenticated, { plan: urlPlan, billing: billingInterval, intro: intro?.version }));
  }

  async function handleBuyAiCredits(packId) {
    if (!packId || checkoutPlan) return;
    if (!isAuthenticated || !customerUserId) {
      setCheckoutNotice({
        type: "error",
        message: "Please sign in before buying AI listing credits.",
      });
      return;
    }
    setCheckoutPlan(packId);
    try {
      const data = await getCheckoutConfig({
        intent_type: "ai_credits",
        credit_pack_id: packId,
      });
      await openPaddleCheckout({
        priceId: data?.selected_price_id || data?.price_id,
        checkoutConfig: data,
        checkoutIntentId: data?.checkout_intent_id,
        creditPackId: data?.credit_pack_id || packId,
        plan: data?.credit_pack_id || packId,
        email: customerEmail || undefined,
        countryCode: customerCountryCode,
        userId: customerUserId,
        onCheckoutComplete: () => {
          setCheckoutNotice({
            type: "success",
            message: "AI credits purchased. We are syncing your account...",
          });
        },
        onCheckoutClosed: () => {
          setCheckoutPlan(null);
        },
      });
    } catch (err) {
      console.warn("[PricingPage] AI credits checkout failed:", err?.message || err);
      setCheckoutPlan(null);
      setCheckoutNotice({
        type: "error",
        message: err?.response?.data?.detail || err?.message || "Could not open AI credits checkout.",
      });
    }
  }

  return (
    <main className="landing-page pricing-page">
      <PublicHeader
        theme={theme}
        setTheme={setTheme}
        guestCtaLabel="View plans"
      />

      {!existing && <PricingOffer signedIn={isAuthenticated} />}
      {change && <PlanChange target={change} onClose={() => setChange(null)} />}

      {/* Hero Header Section */}
      <section className="pricing-hero">
        <div className="pricing-hero-inner">
          <h1>Spend less time uploading.<br /><span>Make more time for art.</span></h1>
          <p>Choose a plan to automate uploads to Redbubble, TeePublic, or both.</p>
        </div>
      </section>

      {/* Subscription Cards & Toggle */}
      <section className="landing-section pricing-subscriptions" aria-label="Subscription plans">
        <div className="landing-container">
          <div className="landing-billing-toggle-container">
            <div className="landing-billing-toggle">
              <button
                type="button"
                className={`landing-billing-toggle-btn ${billingInterval === "monthly" ? "active" : ""}`}
                aria-pressed={billingInterval === "monthly"}
                onClick={() => setBillingInterval("monthly")}
              >
                Monthly{Number.isFinite(nextExpiry) && (
                  <Gift className="monthly-gift" size={16} role="img" aria-label="First-month discount for new subscribers" />
                )}
              </button>
              <button
                type="button"
                className={`landing-billing-toggle-btn ${billingInterval === "annual" ? "active" : ""}`}
                aria-pressed={billingInterval === "annual"}
                onClick={() => setBillingInterval("annual")}
              >
                Annual (Save 16.67%)
              </button>
            </div>
          </div>

          <div className="landing-pricing-grid" id="top-plans">
            {pricingPlans.map((plan) => {
              const isAnnual = billingInterval === "annual";
              const intro = isAnnual ? null : introOffers[plan.planId];
              const priceText = intro ? formatUsd(intro.cents/100) : isAnnual
                ? formatUsd(SUBSCRIPTION_PRICES[plan.planId].annual / 12)
                : formatUsd(SUBSCRIPTION_PRICES[plan.planId].monthly);
              const subLabel = intro ? "Then "+formatUsd(SUBSCRIPTION_PRICES[plan.planId].monthly)+"/month · New subscribers only" : isAnnual ? "Billed annually" : "Billed monthly";

              const isConfigured = paddleReady;

              const isLoading = checkoutPlan === plan.planId;
              const isCurrentPlan = existing && subscription.plan?.replace("-", "_") === plan.planId &&
                (subscription.billing_cycle === billingInterval || (isAnnual && subscription.billing_cycle === "yearly"));
              const disabled = (Boolean(checkoutPlan) && !isLoading) || !isConfigured;

              const yearlyTotal = formatUsd(SUBSCRIPTION_PRICES[plan.planId].annual);
              const buttonText = isLoading
                ? "Opening checkout..."
                : intro ? "Start for "+priceText : (isAnnual ? `Subscribe - ${yearlyTotal}/year` : "Subscribe now");

              return (
                <article id={plan.planId === "all_platforms" ? "all-platforms" : undefined} className={`landing-pricing-card${plan.featured ? " is-featured" : ""}`} key={plan.name}>
                  {plan.featured && <span className="pricing-popular-banner">Most popular <WandSparkles size={15} aria-hidden="true" /></span>}
                  <div className="landing-pricing-card-head">
                    <div>
                      <div className="landing-plan-title-with-logos">
                        <h3>{plan.name}</h3>
                        {plan.planId === "redbubble" && (
                          <Icon name="redbubble" className="landing-plan-title-logo" />
                        )}
                        {plan.planId === "teepublic" && (
                          <Icon name="teepublic" className="landing-plan-title-logo" />
                        )}
                        {plan.planId === "all_platforms" && (
                          <div className="landing-plan-title-logos-group">
                            <Icon name="redbubble" className="landing-plan-title-logo" />
                            <Icon name="teepublic" className="landing-plan-title-logo" />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <strong>{priceText}<span className="landing-price-period">{intro ? " first month" : " /month"}</span></strong>
                  <span className="landing-plan-subtitle">{subLabel}</span>
                  {isAnnual && (
                    <div className="landing-plan-total-line">
                      {yearlyTotal}/year total
                    </div>
                  )}
                  {existing && !canChange ? (
                    <a className="landing-btn landing-btn-secondary pricing-plan-cta" href="/billing">Manage billing</a>
                  ) : isCurrentPlan ? (
                    <button
                      type="button"
                      className="landing-btn landing-btn-current-plan pricing-plan-cta"
                      disabled={true}
                    >
                      <Icon name="check" style={{ marginRight: "8px" }} />
                      <span>Your Current Plan</span>
                    </button>
                  ) : canChange ? (
                    <button type="button" className="landing-btn landing-btn-primary pricing-plan-cta"
                      onClick={() => setChange({ plan: plan.planId, cycle: billingInterval })}>
                      Review change <ArrowRight size={17} aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`landing-btn landing-btn-${plan.featured ? "primary" : "secondary"} pricing-plan-cta`}
                      onClick={() => handleStartCheckout(plan.planId, intro)}
                      disabled={auth?.loading || (isAuthenticated && !subscription) || disabled || isLoading}
                      aria-busy={isLoading || undefined}
                      title={!paddleReady ? "Checkout temporarily unavailable" : undefined}
                    >
                      <span>{buttonText}</span>
                      {!isLoading && (
                        plan.featured ? (
                          <span className="landing-btn-svg landing-btn-arrow" aria-hidden="true" />
                        ) : (
                          <Icon name="chevronRight" />
                        )
                      )}
                    </button>
                  )}

                  <div className="plan-confidence">
                    <span><LockKeyhole size={15} aria-hidden="true" /> Secure checkout via Paddle</span>
                    <span><CheckCircle2 size={15} aria-hidden="true" /> Cancel renewal anytime</span>
                    <a href="/refund-policy"><ShieldCheck size={15} aria-hidden="true" /> <span>7-day money-back guarantee if you are not satisfied with your first subscription</span></a>
                  </div>

                  <ul>
                    {plan.details.map((detail) => (
                      <li key={detail.id}>
                        <FeatureInfo planId={plan.planId} feature={detail} />
                        <span>{detail.label}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
          <UploadTimeEstimate />
        </div>
      </section>

      {/* AI Listing Credits Section */}
      <section className="pricing-tokens-section" id="ai-listing-credits">
        <div className="pricing-tokens-card">
          <div className="pricing-tokens-header">
            <div className="pricing-tokens-label-row">
              <div className="pricing-tokens-badge">
                <Icon name="sparkle" style={{ width: "12px", height: "12px", strokeWidth: 2.2 }} />
                <span>AI LISTING CREDITS</span>
              </div>
              <button
                type="button"
                className="pricing-guarantee-info pricing-tokens-info"
                aria-label="How AI Listing Credits work"
                aria-describedby="ai-listing-credit-explanation"
              >
                <Info size={14} strokeWidth={2.3} />
                <span
                  id="ai-listing-credit-explanation"
                  className="pricing-guarantee-tooltip pricing-tokens-tooltip"
                  role="tooltip"
                >
                  1 AI Listing Credit generates listing content for 1 design.
                </span>
              </button>
            </div>
            <h2>Need more AI listing credits?</h2>
            <p>
              Add one-time credits when you want more AI title, description, and tag drafts after your daily allowance runs out.
            </p>
          </div>

          <div className="pricing-tokens-grid pricing-tokens-grid-curated">
            {visibleAiCreditPacks.map((pack) => {
              const badgeClass = pack.badge ? pack.badge.toLowerCase().replace(" ", "-") : "";
              return (
                <article className="pricing-tokens-item" key={pack.id}>
                  <div className="pricing-tokens-item-head">
                    <div className="pricing-tokens-item-head-title-group">
                      <strong>{pack.label}</strong>
                      {pack.badge && (
                        <span className={`pricing-tokens-item-badge ${badgeClass}`}>
                          {pack.badge}
                        </span>
                      )}
                    </div>
                    <span className="pricing-tokens-item-price">{pack.price}</span>
                  </div>
                  <div className="pricing-tokens-item-desc">
                    {pack.description}
                  </div>
                  <button
                    type="button"
                    className="landing-btn landing-btn-secondary"
                    onClick={() => handleBuyAiCredits(pack.id)}
                    disabled={Boolean(checkoutPlan)}
                    aria-busy={checkoutPlan === pack.id || undefined}
                  >
                    <span>{checkoutPlan === pack.id ? "Opening checkout..." : "Buy now"}</span>
                    {checkoutPlan !== pack.id && <Icon name="chevronRight" />}
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    <section className="pricing-guarantee-container">
      <div className="pricing-guarantee-card">
        <div className="pricing-guarantee-icon-wrapper">
          <ShieldCheck size={28} strokeWidth={2} />
        </div>
        <div className="pricing-guarantee-content">
          <div className="pricing-guarantee-title-row">
            <h2>7-Day Money-Back Guarantee</h2>
          </div>
          <p>
            Subscribe with confidence. If PodPilot is not right for you, request a refund within your first 7 days of purchase, subject to our <a href="/refund-policy">Refund Policy</a> and applicable consumer rights.
          </p>
          <div className="pricing-guarantee-checkmarks">
            <div className="pricing-guarantee-check-item">
              <CheckCircle2 size={16} />
              <span>7 days (168 hours) from first successful subscription payment</span>
            </div>
            <div className="pricing-guarantee-check-item">
              <CheckCircle2 size={16} />
              <span>Request via PodPilot support or Paddle</span>
            </div>
            <div className="pricing-guarantee-check-item">
              <CheckCircle2 size={16} />
              <span>Statutory rights remain available where applicable</span>
            </div>
          </div>
        </div>
      </div>
    </section>

      {/* Accordion FAQ Section */}
      <section className="pricing-faq-section" id="faq">
        <div className="pricing-faq-heading">
          <h2>Pricing questions</h2>
        </div>

        <div className="pricing-faq-list">
          {faqs.map((faq, index) => {
            const isOpen = openFaq === index;
            return (
              <div className={`pricing-faq-item${isOpen ? " is-open" : ""}`} key={faq.question}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? -1 : index)}
                  aria-expanded={isOpen}
                >
                  <span>{faq.question}</span>
                  <Icon name="chevronDown" />
                </button>
                <div className="pricing-faq-answer">
                  <div className="pricing-faq-answer-inner">
                    <p>{faq.answer}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pricing-faq-cta-card">
          <span>Not sure which plan fits your upload workflow?</span>
          <a href="/contact" className="landing-btn landing-btn-primary">
            <span>Ask Support</span>
            <ArrowRight size={16} strokeWidth={2} style={{ marginLeft: "4px" }} />
          </a>
        </div>
      </section>

      {/* Checkout notice toast */}
      {checkoutNotice && (
        <div
          className={`landing-pricing-toast landing-pricing-toast-${checkoutNotice.type}`}
          style={{ zIndex: 999999 }}
          role={checkoutNotice.type === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          <span>{checkoutNotice.message}</span>
          <button type="button" onClick={dismissNotice} aria-label="Dismiss">
            <Icon name="x" />
          </button>
        </div>
      )}

      {/* Footer */}
      <PublicFooter />
    </main>
  );
}
