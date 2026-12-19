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
  const [revision,refresh] = useState(0);
  return <><ExternalLinks onCreated={()=>refresh(v=>v+1)} /><PromoCodes key={revision} /><Panel title="Affiliate account links">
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
      <small>This section is for active affiliates. All destinations share one referral code and totals.
        Visitors are counted by browser ID. Buyers count once across eligible payments. Gross sales exclude reversed commissions and do not deduct fees.</small>
    </div>
  </Panel></>;
}

type External = {label:string; slug:string; visitors:number; clicks:number; signups:number; buyers:number};
function ExternalLinks({onCreated}:{onCreated:()=>void}) {
  const endpoint = "/api/admin/affiliates/external-links";
  const links = useRemote(() => api<External[]>(endpoint), []);
  const [label, setLabel] = useState("");
  const [slug, setSlug] = useState("");
  const [destination, setDestination] = useState("/");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function create() {
    setBusy(true);
    try {
      await api(endpoint, {method: "POST", body: JSON.stringify({label, slug, destination})});
      setNotice("Created /r/" + slug);
      setSlug(""); setLabel(""); links.retry(); onCreated();
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not create link."); }
    finally { setBusy(false); }
  }
  return <Panel title="Partner links without an account">
    <div className="partner-links">
      <label>Partner name<input value={label} maxLength={80} placeholder="Ahmed" onChange={e=>setLabel(e.target.value)} /></label>
      <label>Landing page<select value={destination} onChange={e=>setDestination(e.target.value)}>
        <option value="/">Home</option><option value="/pricing">Pricing</option>
        <option value="/redbubble-upload-automation">Redbubble</option>
        <option value="/teepublic-upload-automation">TeePublic</option>
      </select></label>
      <div className="partner-url"><span>podpilot.space/r/</span>
        <input aria-label="Custom link name" placeholder="ahmed" value={slug} maxLength={40} onChange={e=>setSlug(e.target.value.toLowerCase())}/>
        <button disabled={busy || !label.trim() || !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)} onClick={create}>{busy ? "Creating..." : "Create link"}</button>
      </div>
      <small>Use 3 to 40 letters, numbers or internal hyphens. Links are permanent. Tracking requires marketing consent. Buyers include completed subscription payments before refunds. No automatic commission.</small>
      <small role="status">{notice}</small>
      <div className="partner-url"><button onClick={links.retry}>{links.loading ? "Loading..." : "Refresh stats"}</button>
      {Boolean(links.error) && <span>Could not load links. Try again.</span>}</div>
      {links.data?.map(row => {
        const url = "https://podpilot.space/r/" + row.slug;
        return <section className="custom-links" key={row.slug}>
          <div className="partner-url"><strong>{row.label}</strong><input aria-label="Partner URL" value={url} readOnly onFocus={e=>e.target.select()}/>
            <button onClick={async()=>{try {await navigator.clipboard.writeText(url);setNotice("Copied /r/"+row.slug);} catch {setNotice("Select the URL and copy manually.");}}}>Copy link</button>
          </div>
          <div className="partner-stats">{Object.entries({Clicks:row.clicks,"Unique browsers":row.visitors,Signups:row.signups,Buyers:row.buyers}).map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
        </section>;
      })}
    </div>
  </Panel>;
}

type Promo = {code:string; percent:number; active:number; partner:string|null; sales:number};
function PromoCodes() {
  const [partner,setPartner] = useState("");
  const [editing,setEditing] = useState(false);
  const options = useRemote(() => api<{id:string;label:string}[]>("/api/admin/partner-promos/options"), []);
  function start(item?: Promo) {
    setCode(item?.code ?? "");
    setPartner(item?.partner ?? "");
    setPercent(item ? String(item.percent) : "");
    setEditing(Boolean(item));
    setError("");
  }
  const endpoint = "/api/admin/partner-promos";
  const list = useRemote(() => api<Promo[]>(endpoint), []);
  const [code,setCode] = useState("");
  const [percent,setPercent] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function save(pause?: string) {
    if (pause && !window.confirm("Stop accepting "+pause+" for new checkouts?")) return;
    setBusy(true);
    setError("");
    try {
      await api(pause ? endpoint+"/"+pause+"/pause" : editing ? endpoint+"/edit" : endpoint,
        {method:"POST",body:pause ? undefined : JSON.stringify({code,percent:Number(percent),partner:partner || null})});
      if (!pause || pause === code) start();
      list.retry();
    } catch (e) {setError(e instanceof Error ? e.message : "Could not update codes.");}
    finally {setBusy(false);}
  }
  return <Panel title="Promo codes">
    <div className="partner-links">
      <label>Code<input id="promo-edit" disabled={editing} placeholder="WELCOME20" value={code} maxLength={32} onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
      <label>Linked partner (optional)
        <select value={partner} onChange={e=>setPartner(e.target.value)}>
          <option value="">No partner</option>
          {options.data?.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      {Boolean(options.error) && <button onClick={options.retry}>Reload partners</button>}
      <label>First payment discount (%)<input type="number" min="1" max="99" placeholder="20" value={percent} onChange={e=>setPercent(e.target.value)}/></label>
      <div className="partner-url">
        <button disabled={busy || !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code) || !/^[1-9][0-9]?$/.test(percent)} onClick={()=>save()}>{editing ? "Save changes" : "Create code"}</button>
        {editing && <button disabled={busy} onClick={()=>start()}>Cancel</button>}
        <span>First payment only. The linked partner takes priority over a referral link. Changes apply to new checkouts.</span>
      </div>
      {Number(percent) > 92 && <small role="alert" style={{color:"var(--warning)"}}>
        Paddle requires at least $0.70. {Number(percent) > 93 ? "This discount only works on annual plans." : "This discount excludes monthly solo plans."} Use 92% or less for all plans.
      </small>}
      {error && <small role="alert">{error}</small>}
      {Boolean(list.error) && <button onClick={list.retry}>Retry loading codes</button>}
      {list.data?.map(item=><div key={item.code} className="partner-url">
        <strong>{item.code}</strong><span>{item.percent}% off{item.percent > 93 ? " (annual only)" : item.percent === 93 ? " (excludes monthly solo)" : ""}</span>
        <span>{item.partner ? options.data?.find(p=>p.id===item.partner)?.label || "Linked partner" : "No partner"}</span>
        <span>{item.sales} sales</span>
        {item.active === 1 && <button disabled={busy} onClick={()=>{start(item);document.getElementById("promo-edit")?.scrollIntoView({block:"center"});}}>Edit</button>}
        {item.active ? <button disabled={busy} onClick={()=>save(item.code)}>Deactivate</button> : <span>Inactive</span>}
      </div>)}
    </div>
  </Panel>;
}
