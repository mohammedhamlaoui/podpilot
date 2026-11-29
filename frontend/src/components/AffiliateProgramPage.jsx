import { useState } from "react";
import { ArrowRight, Calculator, Check, CircleDollarSign, Link2, TrendingUp, Wallet } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { SUBSCRIPTION_PRICES, formatUsd } from "../config/commercial";
import { useSeo } from "../utils/useSeo";
import PublicFooter from "./PublicFooter";
import PublicHeader from "./PublicHeader";

export const canonicalPath = "/affiliate-program";
export const canonicalUrl = `https://podpilot.space${canonicalPath}`;
export const seoTitle = "PodPilot Affiliate Program | Earn from POD Referrals";
export const seoDescription = "Share PodPilot with print-on-demand sellers. Earn $2 on each eligible subscription payment, including qualifying renewals.";
export const schemaGraph = [{
  "@type": "BreadcrumbList",
  "@id": `${canonicalUrl}#breadcrumb`,
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: "https://podpilot.space/" },
    { "@type": "ListItem", position: 2, name: "Affiliate Program", item: canonicalUrl },
  ],
}];

export default function AffiliateProgramPage({ theme, setTheme }) {
  const { user } = useAuth();
  const [payments, setPayments] = useState(20);
  const [mix, setMix] = useState({ redbubble: 30, teepublic: 30, bundle: 40 });
  const plans = [
    { key: "redbubble", priceKey: "redbubble", name: "Redbubble", count: Math.floor(payments * mix.redbubble / 100) },
    { key: "teepublic", priceKey: "teepublic", name: "TeePublic", count: Math.floor(payments * mix.teepublic / 100) },
    { key: "bundle", priceKey: "all_platforms", name: "Redbubble + TeePublic", count: 0 },
  ];
  plans[2].count = payments - plans[0].count - plans[1].count;
  const updateMix = (key, value) => {
    setMix((current) => {
      const nextValue = Number(value);
      const otherKeys = Object.keys(current).filter((item) => item !== key);
      const remaining = 100 - nextValue;
      const oldRemaining = current[otherKeys[0]] + current[otherKeys[1]];
      const first = oldRemaining
        ? Math.round(remaining * current[otherKeys[0]] / oldRemaining)
        : Math.round(remaining / 2);
      return { ...current, [key]: nextValue, [otherKeys[0]]: first, [otherKeys[1]]: remaining - first };
    });
  };
  const joinHref = user ? "/affiliate" : "/signup?redirect=%2Faffiliate";
  useSeo({ title: seoTitle, description: seoDescription, canonical: canonicalPath,
    ogImage: "https://podpilot.space/brand/podpilot-og-v2.png", ogType: "website", jsonLd: schemaGraph });

  return (
    <div className="affiliate-program-page affiliate-simple">
      <PublicHeader theme={theme} setTheme={setTheme} activePath={canonicalPath} />
      <main>
        <section className="affiliate-simple-hero landing-container">
          <div className="affiliate-simple-copy">
            <span className="affiliate-simple-kicker"><CircleDollarSign size={18} /> PODPILOT AFFILIATE PROGRAM</span>
            <h1>Share the workflow.<br /><em>Earn as they grow.</em></h1>
            <p>Recommend PodPilot to print-on-demand sellers. Earn <strong>$2 for every eligible subscription payment</strong> from customers you refer, including qualifying renewals.</p>
            <a className="affiliate-simple-button" href={joinHref}>Join the program <ArrowRight size={20} /></a>
            <span className="affiliate-simple-caption">Free to join · Personal referral link · Clear earnings dashboard</span>
          </div>
          <div className="affiliate-simple-visual" aria-label="How your PodPilot referral works">
            <div className="affiliate-simple-visual-top"><span>YOUR REFERRAL FLOW</span><span className="affiliate-simple-live"><span /> Tracked</span></div>
            <div className="affiliate-simple-flow"><span><Link2 /> Share your link</span><ArrowRight /><span><Check /> Seller subscribes</span><ArrowRight /><span><CircleDollarSign /> Earn $2</span></div>
            <div className="affiliate-simple-note">A useful recommendation can keep earning when an eligible customer renews.</div>
          </div>
        </section>
        <section className="affiliate-simple-estimate">
          <div className="landing-container">
            <div className="affiliate-simple-heading">
              <span className="affiliate-simple-kicker">EARNINGS CALCULATOR</span>
              <h2>See your potential earnings.</h2>
              <p>Adjust eligible payments and the plan mix to explore an example.</p>
            </div>
            <div className="affiliate-simple-estimate-grid">
              <div className="affiliate-simple-panel">
                <div className="affiliate-simple-panel-head"><span className="affiliate-simple-panel-icon"><Calculator size={21} /></span><h3>Customize projections</h3></div>
                <div className="affiliate-simple-control">
                  <label htmlFor="affiliate-payments">MONTHLY ELIGIBLE PAYMENTS <strong>{payments}</strong></label>
                  <input id="affiliate-payments" type="range" min="1" max="500" value={payments} onChange={(event) => setPayments(Number(event.target.value))} />
                  <div className="affiliate-simple-range"><span>1</span><span>500</span></div>
                </div>
                <div className="affiliate-simple-mix">
                  <h4><span /> PLAN MIX</h4>
                  {plans.map((plan) => (
                    <div className="affiliate-simple-mix-row" key={plan.key}>
                      <label htmlFor={`affiliate-mix-${plan.key}`}>
                        <span>{plan.name}<small>{formatUsd(SUBSCRIPTION_PRICES[plan.priceKey].monthly)}/mo · {formatUsd(SUBSCRIPTION_PRICES[plan.priceKey].annual)}/yr</small></span>
                        <strong>{mix[plan.key]}%</strong>
                      </label>
                      <input id={`affiliate-mix-${plan.key}`} type="range" min="0" max="100" value={mix[plan.key]} onChange={(event) => updateMix(plan.key, event.target.value)} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="affiliate-simple-panel">
                <div className="affiliate-simple-panel-head"><span className="affiliate-simple-panel-icon"><TrendingUp size={21} /></span><h3>Your potential earnings</h3></div>
                <div className="affiliate-simple-summary">
                  <div className="is-featured"><span>MONTHLY</span><strong>${payments * 2}</strong><small>at this payment volume</small></div>
                  <div><span>YEARLY</span><strong>${payments * 24}</strong><small>if volume stays the same</small></div>
                  <div><span>PER PAYMENT</span><strong>$2</strong><small>fixed commission</small></div>
                </div>
                <h4 className="affiliate-simple-breakdown-title">BREAKDOWN BY PLAN</h4>
                <div className="affiliate-simple-breakdown">
                  {plans.map((plan) => (
                    <div key={plan.key}><span><i />{plan.name}<small>{plan.count} payments × $2</small></span><strong>${plan.count * 2}/mo</strong></div>
                  ))}
                </div>
                <p className="affiliate-simple-calculator-note"><Check size={18} /> PodPilot pays $2 on each eligible subscription payment, including qualifying renewals. Plan prices do not change the commission.</p>
              </div>
            </div>
            <p className="affiliate-simple-disclaimer">Illustrative estimates only. Actual earnings depend on successful eligible payments, the 30-day holding period, refunds, and the affiliate program terms.</p>
          </div>
        </section>
        <section className="landing-container affiliate-simple-benefits">
          <div className="affiliate-simple-heading"><span className="affiliate-simple-kicker">THE ESSENTIALS</span><h2>Simple to share. Easy to follow.</h2></div>
          <div className="affiliate-simple-cards">
            <article><span className="affiliate-simple-icon"><Link2 /></span><h3>One personal link</h3><p>Share PodPilot with your audience. Referral visits are tracked for 30 days.</p></article>
            <article><span className="affiliate-simple-icon"><TrendingUp /></span><h3>Eligible renewals count</h3><p>Qualifying subscription renewals can add another $2 commission.</p></article>
            <article><span className="affiliate-simple-icon"><Wallet /></span><h3>See your earnings</h3><p>Track clicks, signups, commissions, and payout requests in your dashboard.</p></article>
          </div>
          <p className="affiliate-simple-terms">Commissions have a 30-day hold and a $20 minimum payout. AI credit purchases do not qualify; refunds and chargebacks can reverse commissions.</p>
        </section>
        <section className="affiliate-simple-cta"><div className="landing-container"><h2>Ready to recommend PodPilot?</h2><p>Join, get your link, and share a tool built for Redbubble and TeePublic sellers.</p><a className="affiliate-simple-button" href={joinHref}>Join the affiliate program <ArrowRight size={20} /></a></div></section>
      </main>
      <PublicFooter />
    </div>
  );
}
