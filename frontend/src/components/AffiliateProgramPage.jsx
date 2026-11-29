import { useState } from "react";
import { ArrowRight, Check, CircleDollarSign, Link2, TrendingUp, Wallet } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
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
          <div className="landing-container affiliate-simple-estimate-grid">
            <div>
              <span className="affiliate-simple-kicker">EXPLORE THE POTENTIAL</span>
              <h2>See what referrals could earn.</h2>
              <p>Choose a number of eligible subscription payments in a month. This is an illustration, not an earnings guarantee.</p>
              <label htmlFor="affiliate-payments">Eligible payments <strong>{payments}</strong></label>
              <input id="affiliate-payments" type="range" min="1" max="100" value={payments} onChange={(event) => setPayments(Number(event.target.value))} />
              <div className="affiliate-simple-range"><span>1</span><span>100</span></div>
            </div>
            <div className="affiliate-simple-result"><span>Illustrative monthly commission</span><strong>${payments * 2}</strong><p>{payments} eligible payments × $2 per payment</p></div>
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
