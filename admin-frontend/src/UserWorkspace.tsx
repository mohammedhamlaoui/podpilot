import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { IconArrowLeft, IconExternalLink, IconFileText, IconNote, IconRefresh, IconShieldLock, IconX } from "@tabler/icons-react";
import { api, apiUrl, Metric, Page } from "./api";
import { DataTable, EmptyState, ErrorState, MetricCard, PageHeader, Pagination, Panel, Skeleton, StatusBadge, useRemote } from "./components";
import "./user-workspace.css";

type Row = Record<string, unknown>;
type UserDetail = { identity: Row; account_control: Row; account_control_status: string; counts: Record<string, Metric>; related_status: Record<string, string>; subscriptions: Row[]; designs: Row[]; uploads: Row[] };
type Tab = "overview" | "billing" | "designs" | "uploads" | "ai" | "devices" | "activity";
type Action = "suspend" | "reactivate" | "revoke-sessions" | "send-recovery";

const tabs: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "billing", label: "Billing" },
  { id: "designs", label: "Designs" }, { id: "uploads", label: "Uploads" },
  { id: "ai", label: "AI usage" }, { id: "devices", label: "Devices" },
  { id: "activity", label: "Activity & notes" },
];

function display(value: unknown) { return value === null || value === undefined || value === "" ? "—" : String(value); }
function date(value: unknown) { if (!value) return "—"; const parsed = new Date(String(value)); return Number.isNaN(parsed.getTime()) ? display(value) : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(parsed); }
function moneyMinor(value: unknown, currency: unknown) { if (value === null || value === undefined) return "Unavailable"; return new Intl.NumberFormat("en-US", { style: "currency", currency: String(currency || "USD") }).format(Number(value) / 100); }
function status(value: unknown) { return <StatusBadge value={String(value || "unknown")} />; }

function PrivatePreview({ id }: { id: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    fetch(apiUrl(`/api/admin/designs/${encodeURIComponent(id)}/preview?kind=thumbnail`), { credentials: "include" })
      .then(response => { if (!response.ok) throw new Error("Preview unavailable"); return response.blob(); })
      .then(blob => { if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id]);
  return <div className="customer-preview">{url ? <img src={url} alt="Private customer design preview" /> : <span>{error ? "Preview unavailable" : "Loading preview…"}</span>}</div>;
}

function RecordTable({ userId, kind, title, description, onSelect }: { userId: string; kind: string; title: string; description?: string; onSelect?: (row: Row) => void }) {
  const [pageNo, setPageNo] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  useEffect(() => { const timer = window.setTimeout(() => { setSearch(query); setPageNo(1); }, 300); return () => window.clearTimeout(timer); }, [query]);
  const remote = useRemote(() => api<Page<Row>>(`/api/admin/users/${encodeURIComponent(userId)}/records/${kind}?page=${pageNo}&page_size=25&search=${encodeURIComponent(search)}&status=${encodeURIComponent(filter)}`), [userId, kind, pageNo, search, filter]);
  const columns: Record<string, { key: string; label: string }[]> = {
    subscriptions: [{ key: "plan", label: "Plan" }, { key: "status", label: "Status" }, { key: "billing_cycle", label: "Interval" }, { key: "current_period_ends_at", label: "Period ends" }, { key: "paddle_subscription_id", label: "Paddle ID" }],
    transactions: [{ key: "paddle_transaction_id", label: "Transaction" }, { key: "gross_amount_minor", label: "Gross" }, { key: "status", label: "Status" }, { key: "occurred_at", label: "Recorded" }],
    refunds: [{ key: "paddle_adjustment_id", label: "Adjustment" }, { key: "amount_minor", label: "Amount" }, { key: "status", label: "Paddle status" }, { key: "occurred_at", label: "Updated" }],
    designs: [{ key: "title", label: "Design" }, { key: "marketplace", label: "Marketplace" }, { key: "status", label: "Status" }, { key: "created_at", label: "Created" }, { key: "cleanup_at", label: "Cleanup" }],
    uploads: [{ key: "id", label: "Upload job" }, { key: "marketplace", label: "Marketplace" }, { key: "status", label: "Status" }, { key: "uploaded_count", label: "Uploaded" }, { key: "failed_count", label: "Failed" }, { key: "created_at", label: "Started" }],
    "upload-logs": [{ key: "created_at", label: "Time" }, { key: "level", label: "Level" }, { key: "message", label: "Message" }, { key: "design_id", label: "Design ID" }],
    ai: [{ key: "created_at", label: "Time" }, { key: "provider", label: "Provider" }, { key: "feature", label: "Feature" }, { key: "total_tokens", label: "Tokens" }, { key: "estimated_cost_usd", label: "Est. USD" }, { key: "status", label: "Status" }],
    activity: [{ key: "created_at", label: "Time" }, { key: "action", label: "Action" }, { key: "actor_user_id", label: "Owner" }, { key: "reason", label: "Reason" }],
    notes: [{ key: "created_at", label: "Added" }, { key: "actor_user_id", label: "Owner" }, { key: "reason", label: "Note" }],
  };
  const supportsSearch = kind === "designs" || kind === "upload-logs";
  const supportsStatus = ["subscriptions", "transactions", "refunds", "designs", "uploads", "ai"].includes(kind);
  return <Panel title={title} description={description} action={<button className="button secondary small" onClick={remote.retry} aria-label={`Refresh ${title}`}><IconRefresh size={15} />Refresh</button>}>
    {(supportsSearch || supportsStatus) && <div className="customer-filters">{supportsSearch && <input value={query} onChange={event => setQuery(event.target.value)} placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title}`} />}{supportsStatus && <select value={filter} onChange={event => { setFilter(event.target.value); setPageNo(1); }} aria-label="Filter status"><option value="">All statuses</option>{(kind === "subscriptions" ? ["active", "trialing", "past_due", "canceled", "inactive"] : kind === "refunds" ? ["pending_approval", "approved", "rejected"] : kind === "ai" ? ["succeeded", "failed", "unavailable"] : kind === "designs" ? ["pending", "uploading", "uploaded", "failed"] : kind === "uploads" ? ["pending", "running", "completed", "failed"] : ["completed", "billed", "past_due", "canceled"]).map(value => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select>}</div>}
    <DataTable page={remote.data} loading={remote.loading} error={remote.error} onRetry={remote.retry} columns={columns[kind] || []} onRowClick={onSelect} renderCell={(row, key) => key === "status" || key === "marketplace" || key === "level" ? status(row[key]) : key === "gross_amount_minor" || key === "amount_minor" ? moneyMinor(row[key], row.currency_code) : key === "estimated_cost_usd" ? row[key] == null ? "Unavailable" : `$${Number(row[key]).toFixed(4)}` : key.endsWith("_at") ? date(row[key]) : key === "title" ? <><strong>{display(row.title || row.filename)}</strong><small className="cell-subtitle">{display(row.filename)}</small></> : <span className={key.includes("id") ? "mono" : ""}>{display(row[key])}</span>} />
    <Pagination page={remote.data} onChange={setPageNo} />
  </Panel>;
}

function ActionDialog({ userId, action, onClose, onSuccess }: { userId: string; action: Action; onClose: () => void; onSuccess: () => void }) {
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const labels: Record<Action, [string, string]> = {
    suspend: ["Suspend account?", "This customer will lose access across authenticated PodPilot endpoints."],
    reactivate: ["Reactivate account?", "Account access resumes if the subscription also permits it."],
    "revoke-sessions": ["Revoke customer sessions?", "All customer refresh sessions will be invalidated. Existing short-lived access tokens may remain valid until expiry."],
    "send-recovery": ["Send recovery instructions?", "Supabase will email recovery instructions to this customer's address."],
  };
  async function submit() { setBusy(true); setError(""); try { await api(`/api/admin/users/${encodeURIComponent(userId)}/${action}`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) }); onSuccess(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Action failed."); } finally { setBusy(false); } }
  return <div className="modal-layer" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="modal" role="dialog" aria-modal="true" aria-label={labels[action][0]}><header><div><span className="eyebrow">Sensitive action</span><h2>{labels[action][0]}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><IconX /></button></header><p>{labels[action][1]}</p><label>Reason<textarea rows={4} value={reason} onChange={event => setReason(event.target.value)} placeholder="Explain why this action is needed" /></label>{error && <div className="inline-error">{error}</div>}<footer><button className="button secondary" onClick={onClose}>Cancel</button><button className={`button ${action === "suspend" || action === "revoke-sessions" ? "danger" : "primary"}`} disabled={busy || reason.trim().length < 4} onClick={submit}>{busy ? "Applying…" : "Confirm"}</button></footer></div></div>;
}

function DeviceTab({ userId }: { userId: string }) {
  return <div style={{ display: "grid", gap: 20 }}>
    <DevicePanel key={userId + "-login"} userId={userId} login />
    <DevicePanel key={userId + "-upload"} userId={userId} login={false} />
  </div>;
}

function DevicePanel({ userId, login }: { userId: string; login: boolean }) {
  const [pageNo, setPageNo] = useState(1);
  const [selected, setSelected] = useState<Row>();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const kind = login ? "login-devices" : "devices";
  const base = `/api/admin/users/${encodeURIComponent(userId)}`;
  const remote = useRemote(() => api<Page<Row>>(`${base}/records/${kind}?page=${pageNo}&page_size=10`), [userId, kind, pageNo]);
  const action = login ? "Sign out" : "Disconnect";
  function close() {
    if (busy) return;
    setSelected(undefined);
    setReason("");
    setError("");
  }
  async function revoke() {
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`${base}/${kind}/${encodeURIComponent(String(selected.id))}/revoke`, {
        method: "POST", body: JSON.stringify({ reason: reason.trim() }),
      });
      setSelected(undefined);
      setReason("");
      remote.retry();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this device.");
    } finally { setBusy(false); }
  }
  const page = remote.data;
  return <Panel title={login ? "Login devices" : "Upload devices"} description={login
    ? "One entry per browser session, including free accounts. Online means a check-in within the last 150 seconds."
    : "Only one device can control uploads. Disconnecting it stops the next upload step without signing out."}>
    <div style={{ padding: "12px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
      <small>{login ? <>Approximate country · <a href="https://db-ip.com" rel="noreferrer" target="_blank">IP Geolocation by DB-IP</a></>
        : "Extension status reflects replies from the browser, not upload permission."}</small>
      <button className="button secondary small" disabled={remote.loading} onClick={remote.retry}><IconRefresh size={15} /> Refresh</button>
    </div>
    {remote.loading ? <Skeleton /> : remote.error ? <ErrorState error={remote.error} retry={remote.retry} /> :
      page?.status === "unavailable" ? <EmptyState title="Device records unavailable" description="Try refreshing the device list." /> :
      !page?.items.length ? <EmptyState title={login ? "No login recorded yet" : "No upload device registered"}
        description={login ? "A device appears when the user opens PodPilot while signed in." : "A device appears when the customer starts upload automation."} /> :
      <div className="customer-device-list">{page.items.map(device => {
        const revoked = Boolean(device.revoked_at);
        const title = login ? display(device.browser) + " · " + display(device.os) : display(device.device_label || "Browser extension");
        const country = typeof device.country === "string" && /^[A-Z]{2}$/.test(device.country)
          ? new Intl.DisplayNames(["en"], { type: "region" }).of(device.country) : "Country unavailable";
        return <article key={String(device.id)}>
          <div className="customer-device-icon"><IconShieldLock size={20} /></div>
          <div style={{ overflowWrap: "anywhere" }}>
            <strong>{title}</strong>
            <span>{login ? <>{status(revoked ? "revoked" : device.online ? "online" : "offline")} {country} · {display(device.ip)}</> : display(device.user_agent)}</span>
            <small>{login ? "First seen " : "Registered "}{date(login ? device.first_seen : device.created_at)} · Last active {date(login ? device.last_seen : device.last_seen_at)}</small>
            {!revoked && <small>Extension · {device.connected ? "Connected" : device.extension_seen ? "Last seen " + date(device.extension_seen) : "Not detected"}</small>}
          </div>
          {revoked ? <small>{login ? "Signed out" : "Disconnected"} · {date(device.revoked_at)}</small> :
            <button className="button danger small" onClick={() => setSelected(device)}>{action}</button>}
        </article>;
      })}</div>}
    <Pagination page={page} onChange={setPageNo} />
    {selected && <div className="modal-layer"><div className="modal" role="dialog" aria-modal="true" aria-label={action}>
      <header><h2>{action} this {login ? "session" : "device"}?</h2>
        <button className="icon-button" onClick={close} aria-label="Close"><IconX /></button></header>
      <p>{login ? "This session loses PodPilot API access immediately. The browser signs out on its next check-in. Other sessions are unaffected."
        : "The current browser upload queue will stop before its next design."} This action is audited and requires recent Owner authentication.</p>
      <label>Reason<textarea rows={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
      {error && <div className="inline-error">{error}</div>}
      <footer><button className="button secondary" onClick={close}>Cancel</button>
        <button className="button danger" disabled={busy || reason.trim().length < 4} onClick={revoke}>{busy ? "Working…" : action}</button></footer>
    </div></div>}
  </Panel>;
}

function Notes({ userId }: { userId: string }) {
  const [text, setText] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [version, setVersion] = useState(0);
  async function add() { setBusy(true); setError(""); try { await api(`/api/admin/users/${encodeURIComponent(userId)}/notes`, { method: "POST", body: JSON.stringify({ text: text.trim() }) }); setText(""); setVersion(value => value + 1); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the note."); } finally { setBusy(false); } }
  return <><Panel title="Internal notes" description="Owner-only notes are append-only and included in the audit trail."><div className="customer-note-compose"><textarea value={text} onChange={event => setText(event.target.value)} maxLength={1000} rows={3} placeholder="Add context for future support decisions…" aria-label="Internal note" /><div><small>{text.length} / 1000</small><button className="button primary small" onClick={add} disabled={busy || text.trim().length < 4}><IconNote size={16} />{busy ? "Saving…" : "Add note"}</button></div>{error && <div className="inline-error">{error}</div>}</div></Panel><div key={version}><RecordTable userId={userId} kind="notes" title="Note history" /></div></>;
}

function DetailDrawer({ kind, record, onClose }: { kind: "design" | "upload"; record: Row; onClose: () => void }) {
  const id = String(record.id || ""); const remote = useRemote(() => api<Row>(kind === "design" ? `/api/admin/designs/${encodeURIComponent(id)}` : `/api/admin/uploads/${encodeURIComponent(id)}`), [kind, id]);
  const details = kind === "upload" ? (remote.data?.job as Row || record) : remote.data || record;
  const logs = kind === "upload" ? (remote.data?.logs as Row[] || []) : [];
  return <div className="drawer-layer" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><aside className="drawer customer-drawer" role="dialog" aria-modal="true" aria-label={`${kind} details`}><header><div><span className="eyebrow">Customer workspace · read only</span><h2>{display(kind === "design" ? record.title || record.filename : `Upload ${id.slice(0, 8)}`)}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><IconX /></button></header>{kind === "design" && <PrivatePreview id={id} />}{remote.loading ? <Skeleton rows={5} /> : remote.error ? <ErrorState error={remote.error} retry={remote.retry} /> : <dl className="customer-facts">{Object.entries(details).filter(([key]) => !key.includes("r2_key") && !key.includes("token") && !key.includes("secret")).map(([key, value]) => <div key={key}><dt>{key.replaceAll("_", " ")}</dt><dd>{typeof value === "object" && value !== null ? "Details available in the source record" : display(value)}</dd></div>)}</dl>}{kind === "upload" && <div className="customer-drawer-logs"><h3>Job timeline</h3>{logs.length ? logs.map(log => <div key={String(log.id)}><time>{date(log.created_at)}</time><strong>{display(log.level)}</strong><span>{display(log.message)}</span></div>) : <EmptyState title="No job events" description="No upload logs were recorded for this job." />}</div>}</aside></div>;
}

export default function UserWorkspace() {
  const { id = "" } = useParams(); const navigate = useNavigate(); const remote = useRemote(() => api<UserDetail>(`/api/admin/users/${encodeURIComponent(id)}`), [id]);
  const [tab, setTab] = useState<Tab>("overview"); const [billingTab, setBillingTab] = useState("subscriptions"); const [uploadTab, setUploadTab] = useState("uploads"); const [action, setAction] = useState<Action>(); const [drawer, setDrawer] = useState<{ kind: "design" | "upload"; record: Row }>();
  if (remote.loading) return <Skeleton rows={9} />;
  if (remote.error || !remote.data) return <ErrorState error={remote.error || new Error("Customer details unavailable.")} retry={remote.retry} />;
  const identity = remote.data.identity || {}; const control = remote.data.account_control || {}; const counts = remote.data.counts || {}; const relatedStatus = remote.data.related_status || {};
  return <div className="customer-workspace"><button className="customer-back" onClick={() => navigate("/users")}><IconArrowLeft size={16} /> All users</button><PageHeader eyebrow="Customer / account" title={display(identity.full_name || identity.email || "Customer")} description={display(identity.email || id)} actions={<div className="customer-header-actions"><button className="button secondary" onClick={() => setAction("send-recovery")}>Send recovery</button><button className="button secondary" onClick={() => setAction("revoke-sessions")}>Revoke sessions</button><button className={`button ${control.status === "suspended" ? "primary" : "danger"}`} disabled={remote.data.account_control_status === "unavailable"} onClick={() => setAction(control.status === "suspended" ? "reactivate" : "suspend")}>{control.status === "suspended" ? "Reactivate" : "Suspend account"}</button></div>} /><div className="customer-identity-strip"><span>{status(remote.data.account_control_status === "unavailable" ? "unavailable" : control.status || "active")}</span><span>Joined {date(identity.registered_at)}</span><span>Last sign in {date(identity.last_sign_in_at)}</span><button onClick={() => navigator.clipboard.writeText(id)} title="Copy customer ID">Copy customer ID</button></div><div className="metric-grid compact"><MetricCard label="Designs" metric={counts.designs} /><MetricCard label="Upload jobs" metric={counts.uploads} /><MetricCard label="AI requests" metric={counts.ai_usage} /><article className="metric-card"><div className="metric-label">Account control</div><strong>{status(remote.data.account_control_status === "unavailable" ? "unavailable" : control.status || "active")}</strong><div className="metric-meta"><span>{remote.data.account_control_status === "unavailable" ? "Account control source unavailable" : display(control.reason || "No restriction")}</span></div></article></div><nav className="customer-tabs" role="tablist" aria-label="Customer details">{tabs.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}</nav><div className="customer-tab-content" role="tabpanel">{tab === "overview" && <><div className="customer-overview-grid"><Panel title="Account record" description="Verified identity and account controls. Credentials are never displayed."><dl className="customer-facts"><div><dt>User ID</dt><dd className="mono">{id}</dd></div><div><dt>Registered</dt><dd>{date(identity.registered_at)}</dd></div><div><dt>Last sign in</dt><dd>{date(identity.last_sign_in_at)}</dd></div><div><dt>Control reason</dt><dd>{remote.data.account_control_status === "unavailable" ? "Unavailable" : display(control.reason || "No restriction")}</dd></div></dl></Panel><Panel title="Current subscription" description="Access follows the actual subscription status.">{relatedStatus.subscriptions === "unavailable" ? <EmptyState title="Subscription data unavailable" description="The subscription source could not be read." /> : remote.data.subscriptions?.length ? <div className="customer-current-plan"><strong>{display(remote.data.subscriptions[0].plan).replaceAll("_", " ")}</strong>{status(remote.data.subscriptions[0].status)}<p>Period ends {date(remote.data.subscriptions[0].current_period_ends_at)}</p><button className="button secondary small" onClick={() => { setBillingTab("subscriptions"); setTab("billing"); }}>View billing history <IconExternalLink size={15} /></button></div> : <EmptyState title="No subscription record" description="No subscription is linked to this customer in PodPilot." />}</Panel></div><div className="customer-overview-grid"><Panel title="Workspace preview" description="Owner-authorized, read-only view of recent customer designs.">{relatedStatus.designs === "unavailable" ? <EmptyState title="Design data unavailable" description="The design source could not be read." /> : remote.data.designs?.length ? <div className="customer-short-list">{remote.data.designs.slice(0, 5).map(design => <button key={String(design.id)} onClick={() => setDrawer({ kind: "design", record: design })}><IconFileText size={17} /><span><strong>{display(design.title || design.filename)}</strong><small>{display(design.marketplace)} · {date(design.created_at)}</small></span><IconExternalLink size={15} /></button>)}</div> : <EmptyState title="No recent designs" description="Designs will appear here after the customer adds them." />}</Panel><Panel title="Recent uploads" description="Latest recorded browser extension jobs.">{relatedStatus.uploads === "unavailable" ? <EmptyState title="Upload data unavailable" description="The upload source could not be read." /> : remote.data.uploads?.length ? <div className="customer-short-list">{remote.data.uploads.slice(0, 5).map(job => <button key={String(job.id)} onClick={() => setDrawer({ kind: "upload", record: job })}><IconFileText size={17} /><span><strong>{display(job.marketplace)} upload</strong><small>{date(job.created_at)}</small></span>{status(job.status)}</button>)}</div> : <EmptyState title="No recent uploads" description="Upload jobs will appear once a queue is started." />}</Panel></div></>}{tab === "billing" && <><div className="customer-subtabs">{["subscriptions", "transactions", "refunds"].map(kind => <button key={kind} className={billingTab === kind ? "active" : ""} onClick={() => setBillingTab(kind)}>{kind[0].toUpperCase() + kind.slice(1)}</button>)}</div><RecordTable key={billingTab} userId={id} kind={billingTab} title={billingTab[0].toUpperCase() + billingTab.slice(1)} description={billingTab === "refunds" ? "Paddle adjustment status is shown as recorded. No refund action is taken here." : "Records linked to this customer's PodPilot identity."} /></>}{tab === "designs" && <RecordTable userId={id} kind="designs" title="Customer designs" description="Open a design to inspect its listing and private thumbnail without modifying it." onSelect={record => setDrawer({ kind: "design", record })} />}{tab === "uploads" && <><div className="customer-subtabs">{["uploads", "upload-logs"].map(kind => <button key={kind} className={uploadTab === kind ? "active" : ""} onClick={() => setUploadTab(kind)}>{kind === "uploads" ? "Jobs" : "Event log"}</button>)}</div><RecordTable key={uploadTab} userId={id} kind={uploadTab} title={uploadTab === "uploads" ? "Upload jobs" : "Upload event log"} description="Inspect marketplace progress and failures from the browser extension." onSelect={uploadTab === "uploads" ? record => setDrawer({ kind: "upload", record }) : undefined} /></>}{tab === "ai" && <RecordTable userId={id} kind="ai" title="AI request history" description="Token totals are metered usage; dollar amounts are estimates, never provider invoices." />}{tab === "devices" && <DeviceTab userId={id} />}{tab === "activity" && <div className="customer-activity-grid"><Notes userId={id} /><RecordTable userId={id} kind="activity" title="Owner action history" description="Audited actions targeting this customer. Customer login history is not available here." /></div>}</div>{action && <ActionDialog userId={id} action={action} onClose={() => setAction(undefined)} onSuccess={() => { setAction(undefined); remote.retry(); }} />}{drawer && <DetailDrawer kind={drawer.kind} record={drawer.record} onClose={() => setDrawer(undefined)} />}</div>;
}
