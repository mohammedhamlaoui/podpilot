import { useState } from "react";
import { Panel, useRemote } from "./components";
import { api } from "./api";
import "./partner-links.css";

type Partner = Record<string, unknown>;

function CustomLinks({id, path}: {id: string; path: string}) {
  const endpoint = "/api/admin/affiliates/" + id + "/links";
  const links = useRemote(() => api<{slug:string; destination:string}[]>(endpoint), [id]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save() {
    setBusy(true);
    setMessage("");
    try {
      await api(endpoint, {method:"POST", body:JSON.stringify({slug:name, destination:path})});
      setName("");
      links.retry();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this link.");
    } finally { setBusy(false); }
  }
  return <section className="custom-links">
    <label>Custom link to {path === "/" ? "Home" : path}
      <span className="partner-url">
        <span>podpilot.space/r/</span>
        <input placeholder="ahmed" value={name} maxLength={40} disabled={busy}
          onChange={e => { setName(e.target.value.toLowerCase()); setMessage(""); }} />
        <button type="button" disabled={busy || !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(name)}
          onClick={save}>{busy ? "Creating…" : "Create link"}</button>
      </span>
    </label>
    <small>Use 3–40 letters, numbers or internal hyphens. The name and destination are permanent.</small>
    {Boolean(links.error) && <button type="button" onClick={links.retry}>Retry loading saved links</button>}
    {links.data?.map(item => {
      const link = "https://podpilot.space/r/" + item.slug;
      return <div key={item.slug} className="partner-url">
        <input aria-label={"Saved link for " + item.destination} readOnly value={link} onFocus={e => e.currentTarget.select()} />
        <span>{item.destination === "/" ? "Home" : item.destination}</span>
        <button type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setMessage("Copied /r/" + item.slug); }
          catch { setMessage("Select the saved link and copy it manually."); }
        }}>Copy link</button>
      </div>;
    })}
    <span role="status">{message}</span>
  </section>;
}

export default function PartnerLinks({accounts}: {accounts: Partner[]}) {
  const [code, select] = useState("");
  const [path, destination] = useState("/");
  const [copied, feedback] = useState("");
  const eligible = accounts.filter(a => a.status === "active" && /^[A-Z0-9]{8,24}$/.test(String(a.referral_code)));
  const partner = eligible.find(a => a.referral_code === code);
  const url = partner ? "https://podpilot.space" + path + "?ref=" + code : "";
  const signups = Number(partner?.signups);
  const buyers = Number(partner?.paid_customers);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      feedback(url);
    } catch { feedback("manual"); }
  }
  return <Panel title="Partner link generator">
    <div className="partner-links">
      <label>Active partner on this page
        <select value={partner ? code : ""} onChange={e => {select(e.target.value); feedback("");}}>
          <option value="">Choose a partner</option>
          {eligible.map(a => <option key={String(a.id)} value={String(a.referral_code)}>
            {String(a.display_name || a.masked_email || "Partner")} / {String(a.referral_code)}
          </option>)}
        </select>
      </label>
      <label>Landing page
        <select value={path} onChange={e => {destination(e.target.value); feedback("");}}>
          <option value="/">Home</option><option value="/pricing">Pricing</option>
          <option value="/redbubble-upload-automation">Redbubble</option>
          <option value="/teepublic-upload-automation">TeePublic</option>
        </select>
      </label>
      <div className="partner-url">
        <input aria-label="Partner link" readOnly value={url} placeholder="Choose a partner to generate a link" onFocus={e => e.currentTarget.select()} />
        <button type="button" disabled={!url} onClick={copy}>{url && copied === url ? "Copied" : "Copy link"}</button>
      </div>
      {copied === "manual" && <small role="status">Select the link and copy it manually.</small>}
      {partner && <CustomLinks key={code} id={String(partner.id)} path={path} />}
      {partner && <div className="partner-stats">
        {Object.entries({"Unique browsers": partner.unique_visitors, "Signups": partner.signups,
          "Buyers": partner.paid_customers, "Signup to paid": signups && Number.isFinite(buyers) ? (100*buyers/signups).toFixed(1)+"%" : null})
          .map(([label, value]) => <div key={label}>{label}<strong>{String(value ?? "N/A")}</strong></div>)}
      </div>}
      <small>Each partner needs an active affiliate account. All destinations share one referral code and totals.
        Visitors are counted by browser ID. Buyers count once across eligible payments. Gross sales exclude reversed commissions and do not deduct fees.</small>
    </div>
  </Panel>;
}
