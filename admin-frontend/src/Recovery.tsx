import { useState, useEffect } from "react";
import { api } from "./api";
import "./recovery.css";

type Letter = { minutes:number; subject:string; percent:number; body:string; button:string };
type Data = { ready:boolean; campaign:{ address:string; enabled:boolean; letters:Letter[] } };
const endpoint = "/api/admin/recovery";

export default function Recovery() {
  const [data,set] = useState<Data>();
  const [index,select] = useState(0);
  const [message,tell] = useState("");
  const [busy,lock] = useState(false);
  const [html,preview] = useState("");
  const current = data?.campaign.letters[index];
  useEffect(() => {
    api<Data>(endpoint).then(set).catch(() => tell("Unable to load checkout emails. Check the recovery migration."));
  }, []);
  useEffect(() => {
    if (!current) return;
    let active = true;
    const timer = setTimeout(() => {
      api<{html:string}>(endpoint+"/preview",{method:"POST",body:JSON.stringify(current)})
        .then(result => { if(active) preview(result.html); })
        .catch(() => { if(active) preview("Check the fields to see a preview."); });
    },350);
    return () => {active=false; clearTimeout(timer);};
  }, [current]);
  if (!data || !current) return <p>{message || "Loading checkout emails…"}</p>;
  const {campaign,ready} = data;
  const {letters} = campaign;
  function edit(changes:Partial<Data["campaign"]>) {
    tell("");
    set({ready,campaign:{...campaign,...changes}});
  }
  function change(patch:Partial<Letter>) {
    edit({letters:letters.map((l,i)=>i===index?{...l,...patch}:l)});
  }
  const invalid = letters.findIndex((l,i)=>!l.body.trim() || !l.subject.trim() || !l.button.trim() ||
    !Number.isInteger(l.minutes) || l.minutes<15 || l.minutes>43200 ||
    !Number.isInteger(l.percent) || l.percent<0 || l.percent>99 ||
    (i>0 && (letters[i-1].minutes>=l.minutes || letters[i-1].percent>l.percent)));
  async function save(){
    lock(true);
    try {
      await api(endpoint,{method:"POST", body:JSON.stringify(campaign)});
      tell(campaign.enabled?"Saved. Delivery enabled for the scheduled worker.":"Saved. Delivery paused.");
    } catch { tell("Could not save. Check sender configuration and try again."); }
    finally {lock(false);}
  }
  return <section className="recovery">
    <h1>Checkout emails</h1>
    <p>Follow up with opted-in monthly shoppers. Stop after purchase or reward claim.</p>
    <fieldset disabled={busy}>
      <div className="rc-bar">
        <label><input type="checkbox" checked={campaign.enabled} disabled={(!ready || !campaign.address.trim()) && !campaign.enabled}
          onChange={e=>edit({enabled:e.target.checked})}/> Enable delivery</label>
        <button className="button primary" disabled={invalid>=0} onClick={save}>Save sequence</button>
      </div>
      <div className="rc-grid"><div><label>Business mailing address · required before enabling delivery<input maxLength={220} value={campaign.address} onChange={e=>edit({address:e.target.value})}/></label></div></div>
      {!ready && <p>Draft mode · Configure Resend and sender details on the server to enable delivery.</p>}
      <p role="status">{invalid>=0? "Check email "+(invalid+1)+". Fill every field, increase times and keep discounts level or increasing.":message}</p>
      <div className="rc-bar">
        {letters.map((l,i)=><button key={i} aria-pressed={i===index} onClick={()=>select(i)}>Email {i+1} · {l.minutes%60?l.minutes+"m":l.minutes/60+"h"} · {l.percent?l.percent+"%":"Reminder"}</button>)}
        {letters.length<3 && <button onClick={()=>{edit({letters:[...letters,{...current,minutes:letters[letters.length-1].minutes+1440}]}); select(letters.length);}}>+ Add email</button>}
      </div>
      <div className="rc-grid">
        <div>
          <div className="rc-bar">
            <label>Minutes after opt-in<input type="number" min="15" max="43200" value={current.minutes} onChange={e=>change({minutes:Number(e.target.value)})}/></label>
            <label>First month off (%)<input type="number" min="0" max="99" value={current.percent} onChange={e=>change({percent:Number(e.target.value)})}/></label>
          </div>
          <label>Subject<input value={current.subject} maxLength={120} onChange={e=>change({subject:e.target.value})}/></label>
          <label>Message<textarea rows={6} value={current.body} maxLength={1500} onChange={e=>change({body:e.target.value})}/></label>
          <small>Use {"{plan}"} and {"{discount}"} for personalized text. Set 0% for a reminder.</small>
          <label>Button text<input maxLength={48} value={current.button} onChange={e=>change({button:e.target.value})}/></label>
          {letters.length>1 && <button onClick={()=>{edit({letters:letters.filter((_,i)=>i!==index)});select(0);}}>Remove email</button>}
        </div>
        <div><strong>Inbox preview · TeePublic</strong><iframe sandbox="" title="Email preview" srcDoc={html}/></div>
      </div>
    </fieldset>
  </section>;
}
