import ThemeToggle from "./ThemeToggle";
import { CHROME_WEB_STORE_URL } from "../config";
import PlatformIndependenceNotice from "./PlatformIndependenceNotice";
import UploadedDesignCleanup from "./UploadedDesignCleanup";
import { useEffect, useMemo, useRef, useState } from "react";
import api from "../api/client";
import PlanChange from "./PlanChange";
import { formatUsd } from "../config/commercial";
import "./SoloUpgrade.css";
import Icon from "./Icon";
import { Sparkles, Crown, Gem, Puzzle, UserRound, Layers3, CircleCheck, Clock3, CircleAlert, ArrowUpRight } from "lucide-react";
import AiCreditsDashboardCard from "./AiCreditsDashboardCard";
import { dashboardPlanAction } from "../lib/dashboardPlanAction";



const previewAccounts = {
  redbubble: "4f87ff4ab8e6da64e4bf0a132b12d6824f3e3bfe91a5127c40c9b7da7669d176",
  teepublic: "2ddb631f35c3e6bfd939ef703e06282e73fe577c24131fd9d5b898a8f8aa5d44",
};

function TrialUpgradePreview({ userId, plan }) {
  const [allowed, setAllowed] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    if (!userId || !crypto.subtle) return;
    let active = true;
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId)).then(bytes => {
      const digest = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
      if (active) setAllowed(digest === previewAccounts[plan]);
    });
    return () => { active = false; };
  }, [userId, plan]);
  if (!allowed) return null;
  return <>
    <button className="pp-solo-upgrade" type="button" onClick={() => dialog.current.showModal()}>
      <Crown size={18} aria-hidden="true" />
      <span>Upgrade to Both for only <strong>$0.50</strong></span>
      <b>Review upgrade <ArrowUpRight size={16} aria-hidden="true" /></b>
    </button>
    <dialog ref={dialog} className="pp-change" aria-labelledby="preview-title">
      <h2 id="preview-title">Review your plan change</h2>
      <p>Redbubble + TeePublic &middot; Monthly</p>
      <dl>
        <div><dt>Upgrade today</dt><dd>$0.50</dd></div>
        <div><dt>Then monthly</dt><dd>$10.99</dd></div>
      </dl>
      <p>Preview only. You won’t be charged and your plan won’t change.</p>
      <button type="button" className="primary-button" onClick={() => dialog.current.close()}>Close preview</button>
    </dialog>
  </>;
}

function SoloUpgrade({ cycle, platform }) {
  const target = useMemo(() => ({ plan: "all_platforms", cycle }), [cycle]);
  const [price, setPrice] = useState(null);
  const [review, setReview] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.post("/api/billing/plan-change", { ...target, display_only: true }, { signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted && Number.isInteger(data.due) && data.due >= 0) setPrice(data);
        }).catch(() => setPrice(null));
    }, 350);
    const expire = setTimeout(() => setPrice(null), 180000);
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(expire); };
  }, [target]);

  return <>
    {price && <button className="pp-solo-upgrade" type="button" onClick={() => setReview(true)}>
      <Crown size={18} aria-hidden="true" />
      <span>Upgrade to Both &middot; Add {platform} for {price.estimated ? "about" : "only"}{" "}
        <strong>{formatUsd(price.due / 100)}</strong> until your next bill</span>
      <b>Review upgrade <ArrowUpRight size={16} aria-hidden="true" /></b>
    </button>}
    {review && <PlanChange target={target} onClose={() => setReview(false)} />}
  </>;
}

function percent(uploaded, total) {
  if (!total || total === 0) return 0;
  return Math.round((uploaded / total) * 100);
}

const PLATFORM_METRICS = [
  { label: "Total", icon: Layers3, tone: "total" },
  { label: "Uploaded", icon: CircleCheck, tone: "uploaded" },
  { label: "Pending", icon: Clock3, tone: "pending" },
  { label: "Failed", icon: CircleAlert, tone: "failed" },
];

function PlatformStats({ total, uploaded, pending, failed }) {
  const values = { total, uploaded, pending, failed };

  return (
    <div className="pp-dash-platform-stats">
      {PLATFORM_METRICS.filter(({ tone }) => tone !== "failed" || failed > 0).map(({ label, icon: MetricIcon, tone }) => (
        <div className={`pp-platform-metric pp-platform-metric-${tone}`} key={tone}>
          <strong>{values[tone]}</strong>
          <small><MetricIcon size={14} strokeWidth={1.8} aria-hidden="true" />{label}</small>
        </div>
      ))}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="pp-dash-card pp-skeleton-card" aria-hidden="true">
      <span className="pp-skeleton-cell" />
      <span className="pp-skeleton-cell" style={{ width: "60%", height: 28 }} />
      <span className="pp-skeleton-cell" />
    </div>
  );
}

function AiCreditsHeaderPill({ summary }) {
  const hasSubscription = Boolean(summary?.has_subscription);
  const remaining = hasSubscription ? Number(summary?.daily_ai_tokens_remaining ?? summary?.daily_ai_tokens ?? 0) : 0;
  const limit = hasSubscription ? Number(summary?.daily_ai_tokens_limit ?? summary?.daily_ai_tokens ?? 0) : 0;
  const extra = Number(summary?.ai_tokens || 0);
  const totalAvailable = Math.max(remaining, 0) + Math.max(extra, 0);
  const label = hasSubscription ? `${totalAvailable.toLocaleString()} left` : "0 left";
  const detail = hasSubscription
    ? `${Math.max(remaining, 0).toLocaleString()} daily${limit ? ` / ${limit.toLocaleString()}` : ""}${extra ? ` + ${extra.toLocaleString()} extra` : ""}`
    : "No active AI credits";

  return (
    <a
      href="/pricing#ai-listing-credits"
      className="pp-header-ai-credits"
      title={detail}
      aria-label={`AI listing credits: ${detail}`}
    >
      <Sparkles className="ui-icon" strokeWidth={1.8} aria-hidden="true" />
      <span className="pp-header-ai-credits-text">
        <strong>{label}</strong>
        <small>AI credits</small>
      </span>
    </a>
  );
}

export default function Dashboard({ userId, onUploadedDesignsDeleted, redbubbleDesigns, teepublicDesigns, onNavigate, isLoading = false, isRefreshing = false, platformAccess, subscriptionSummary = null, isWorkspaceLocked = false }) {
  const action = dashboardPlanAction(subscriptionSummary);
  const PlanIcon = action.tone === "gold" ? Gem : Crown;
  const canUseRedbubble = Boolean(platformAccess?.redbubble);
  const canUseTeePublic = Boolean(platformAccess?.teepublic);
  const lockedTitle = "Choose a plan to use this feature";

  const stats = useMemo(() => {
    const all = [...(redbubbleDesigns || []), ...(teepublicDesigns || [])];
    const total = all.length;
    const uploaded = all.filter((d) => d.status === "uploaded").length;
    const failed = all.filter((d) => d.status === "failed").length;
    const pending = total - uploaded - failed;
    const progress = percent(uploaded, total);

    const tp = teepublicDesigns || [];
    const tpTotal = tp.length;
    const tpUploaded = tp.filter((d) => d.status === "uploaded").length;
    const tpFailed = tp.filter((d) => d.status === "failed").length;
    const tpPending = tpTotal - tpUploaded - tpFailed;
    const tpProgress = percent(tpUploaded, tpTotal);

    const rb = redbubbleDesigns || [];
    const rbTotal = rb.length;
    const rbUploaded = rb.filter((d) => d.status === "uploaded").length;
    const rbFailed = rb.filter((d) => d.status === "failed").length;
    const rbPending = rbTotal - rbUploaded - rbFailed;
    const rbProgress = percent(rbUploaded, rbTotal);

    return { total, uploaded, failed, pending, progress, tpTotal, tpUploaded, tpFailed, tpPending, tpProgress, rbTotal, rbUploaded, rbFailed, rbPending, rbProgress };
  }, [redbubbleDesigns, teepublicDesigns]);

  return (
    <div className="pp-dashboard">
      <div className="pp-dash-header">
        <div>
          <h1>Dashboard</h1>
          <p>{isLoading ? "Loading dashboard..." : "Overview of your designs across all platforms"}</p>
        </div>
        <div className="pp-dash-header-right">
          <AiCreditsHeaderPill summary={subscriptionSummary} />
          <PlatformIndependenceNotice key={userId} userId={userId} />

          <a href={action.href} className={`pp-plan-action pp-plan-action--${action.tone}`}>
            <PlanIcon size={19} aria-hidden="true" />
            <span>{action.label}</span>
          </a>

          <a
            href={CHROME_WEB_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="pp-header-btn"
          >
            <Puzzle className="ui-icon" strokeWidth={1.8} aria-hidden="true" />
            <span>Get Extension</span>
          </a>

          <ThemeToggle className="pp-dash-theme-toggle" />
          <button
            type="button"
            className="pp-header-profile-btn"
            onClick={() => onNavigate("profile")}
            aria-label="Profile"
          >
            <UserRound className="ui-icon" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </div>

      {(subscriptionSummary?.status || subscriptionSummary?.subscription_status) === "trialing" &&
        ["redbubble", "teepublic"].includes(subscriptionSummary.plan) &&
        <TrialUpgradePreview key={userId + subscriptionSummary.plan} userId={userId} plan={subscriptionSummary.plan} />}
      {!isWorkspaceLocked && action.href.endsWith("#all-platforms") &&
        ["redbubble", "teepublic"].includes(subscriptionSummary?.plan) &&
        (subscriptionSummary.status || subscriptionSummary.subscription_status) === "active" &&
        <SoloUpgrade key={userId + action.href + subscriptionSummary.plan}
          platform={subscriptionSummary.plan === "redbubble" ? "TeePublic" : "Redbubble"}
          cycle={action.href.includes("billing=annual") ? "annual" : "monthly"} />}

      <AiCreditsDashboardCard />

      <div className="pp-dash-section pp-dash-platform-section">
        <div className="pp-dash-section-head">
          <h2>Platform Overview</h2>
          <span>Active upload automation for Redbubble and TeePublic</span>
        </div>

        <div className="pp-dash-platforms">
          <div
            className={`pp-dash-platform-card${!canUseTeePublic ? " pp-dash-platform-card-locked" : ""}`}
            data-platform="teepublic"
            title={!canUseTeePublic ? lockedTitle : undefined}
          >
            <div className="pp-dash-platform-head">
              <div className="pp-dash-platform-title">
                <Icon name="teepublic" />
                <strong>TeePublic</strong>
              </div>
              <span className={`pp-dash-badge ${canUseTeePublic ? "pp-dash-badge-accent" : "pp-dash-badge-locked"}`}>
                {canUseTeePublic ? `${stats.tpProgress}% uploaded` : <><Icon name="lock" /> Preview</>}
              </span>
            </div>
            <p>Prepare TeePublic metadata, colors, products, queues, and upload status.</p>
            <PlatformStats total={stats.tpTotal} uploaded={stats.tpUploaded} pending={stats.tpPending} failed={stats.tpFailed} />
            <div className="pp-dash-platform-progress">
              <span>Upload Progress</span>
              <span>{stats.tpProgress}%</span>
            </div>
            <div className="pp-dash-progress-bar">
              <div className="pp-dash-progress-fill" style={{ "--platform-progress": stats.tpProgress / 100 }} />
            </div>
            <button type="button" className="pp-dash-manage-btn" onClick={() => { console.log("[PodPilot] Manage clicked", "teepublic"); onNavigate("teepublic"); }}>
              Manage <ArrowUpRight className="pp-platform-manage-icon" aria-hidden="true" />
            </button>
            <UploadedDesignCleanup platform="teepublic" userId={userId} onDeleted={onUploadedDesignsDeleted} disabled={isLoading || isWorkspaceLocked || !canUseTeePublic} />
          </div>

          <div
            className={`pp-dash-platform-card${!canUseRedbubble ? " pp-dash-platform-card-locked" : ""}`}
            data-platform="redbubble"
            title={!canUseRedbubble ? lockedTitle : undefined}
          >
            <div className="pp-dash-platform-head">
              <div className="pp-dash-platform-title">
                <Icon name="redbubble" />
                <strong>Redbubble</strong>
              </div>
              <span className={`pp-dash-badge ${canUseRedbubble ? "pp-dash-badge-accent" : "pp-dash-badge-locked"}`}>
                {canUseRedbubble ? `${stats.rbProgress}% uploaded` : <><Icon name="lock" /> Preview</>}
              </span>
            </div>
            <p>Manage Redbubble imports, image matching, queue progress, and upload status.</p>
            <PlatformStats total={stats.rbTotal} uploaded={stats.rbUploaded} pending={stats.rbPending} failed={stats.rbFailed} />
            <div className="pp-dash-platform-progress">
              <span>Upload Progress</span>
              <span>{stats.rbProgress}%</span>
            </div>
            <div className="pp-dash-progress-bar">
              <div className="pp-dash-progress-fill" style={{ "--platform-progress": stats.rbProgress / 100 }} />
            </div>
            <button type="button" className="pp-dash-manage-btn" onClick={() => { console.log("[PodPilot] Manage clicked", "redbubble"); onNavigate("redbubble"); }}>
              Manage <ArrowUpRight className="pp-platform-manage-icon" aria-hidden="true" />
            </button>
            <UploadedDesignCleanup platform="redbubble" userId={userId} onDeleted={onUploadedDesignsDeleted} disabled={isLoading || isWorkspaceLocked || !canUseRedbubble} />
          </div>
        </div>
      </div>

      <div className="pp-dash-summary-head">
        <h2>Upload Snapshot</h2>
        <span style={isRefreshing ? { opacity: 0.55 } : undefined}>
          {isRefreshing ? "Updating quietly..." : "A quick read on this month's workflow"}
        </span>
      </div>

      <div className="pp-dash-cards">
        {isLoading ? (
          <>
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </>
        ) : (
          <>
            <div className="pp-dash-card">
              <div className="pp-dash-card-head">
                <span>Total Designs</span>
                <Icon name="designs" />
              </div>
              <strong className="pp-dash-card-value">{stats.total}</strong>
              <small>Across Redbubble and TeePublic</small>
            </div>
            <div className="pp-dash-card">
              <div className="pp-dash-card-head">
                <span>Uploaded</span>
                <Icon name="check" />
              </div>
              <strong className="pp-dash-card-value pp-dash-success">{stats.uploaded}</strong>
              <small>Successfully published</small>
            </div>
            <div className="pp-dash-card">
              <div className="pp-dash-card-head">
                <span>Pending</span>
                <Icon name="upload" />
              </div>
              <strong className="pp-dash-card-value pp-dash-warning">{stats.pending}</strong>
              <small>Waiting in upload flow</small>
            </div>
            <div className="pp-dash-card">
              <div className="pp-dash-card-head">
                <span>Progress</span>
                <Icon name="queue" />
              </div>
              <strong className="pp-dash-card-value">{stats.progress}%</strong>
              <div className="pp-dash-progress-bar">
                <div className="pp-dash-progress-fill" style={{ width: `${stats.progress}%` }} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
