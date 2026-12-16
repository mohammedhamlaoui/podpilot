import { useState, useEffect } from "react";
import { IconPlayerPause, IconPlayerPlay, IconClock } from "@tabler/icons-react";
import { api } from "./api";
import "./plan-offers.css";

type Offer = { plan:string; version:string; enabled:boolean; active:boolean; starts_at:string|null; ends_at:string|null; days:number; cents:number|null; base:number|null };
const names:Record<string,string> = {annual:"Buy 1 year, get 1 year free",redbubble:"Redbubble",teepublic:"TeePublic",all_platforms:"Redbubble + TeePublic"};
const endpoint="/api/admin/plan-offers";
const usd=(c:number)=>"$"+(c/100).toFixed(2);
const when=(value:string)=>new Date(value).toLocaleString();

function OfferPanel({row,replace}:{row:Offer;replace:(v:Offer)=>void}){
  const [days,setDays]=useState(String(row.days));
  const [price,setPrice]=useState(row.cents?(row.cents/100).toFixed(2):"");
  const [busy,lock]=useState(false);
  const [error,warn]=useState("");
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(timer);},[]);
  const annual=row.plan==="annual";
  const remaining=row.ends_at?Math.max(0,Math.ceil((Date.parse(row.ends_at)-now)/1000)):0;
  const live=row.enabled&&remaining>0;
  const cents=Math.round(Number(price)*100);
  const valid=Number.isInteger(+days)&&+days>=1&&+days<=365&&(annual||(/^\d+(\.\d{1,2})?$/.test(price)&&cents>0&&cents<(row.base||0)));
  const changed=+days!==row.days||(!annual&&cents!==row.cents);
  const countdown=[Math.floor(remaining/86400),Math.floor(remaining/3600)%24,Math.floor(remaining/60)%60,remaining%60];
  async function apply(action:string){
    lock(true);warn("");
    try{
      const data=await api<Offer>(endpoint+"/"+row.plan,{method:"POST",body:JSON.stringify({
        action,version:row.version,days:action==="pause"?row.days:+days,
        cents:annual||action==="pause"?null:cents
      })});
      replace(data);
    }catch(e){warn(e instanceof Error?e.message:"Could not update this offer.");}
    finally{lock(false);}
  }
  return <fieldset disabled={busy} className={annual?"po-annual":""}>
    <div className="po-head"><h2>{names[row.plan]}</h2><span className={live?"po-live":""}>{live?"Live":remaining?"Paused":row.ends_at?"Ended":row.cents?"Draft":"Off"}</span></div>
    <p>{annual?"Redbubble + TeePublic annual · New accounts only · $109.90 for two years":"First subscription only · Renews at "+usd(row.base!)+"/month"}</p>
    {row.ends_at&&<div className="po-time">
      <strong><IconClock size={17}/>{countdown.map((n,i)=>String(n).padStart(2,"0")+["d","h","m","s"][i]).join(" ")}</strong>
      <small>{remaining?"Ends ":"Ended "}{when(row.ends_at)}</small>
    </div>}
    {!annual&&<label>First month (USD)<input type="number" step="0.01" min="0.01" max={(row.base!-1)/100} placeholder="Enter price" value={price} onChange={e=>setPrice(e.target.value)}/></label>}
    <label>Countdown in days<input type="number" min="1" max="365" value={days} onChange={e=>setDays(e.target.value)}/></label>
    {valid&&<p>{annual?"New countdown":usd(cents)+" first month · Save "+usd(row.base!-cents)} · {days} days from start</p>}
    <div className="po-buttons">
      {live&&<button onClick={()=>apply("pause")}><IconPlayerPause size={15}/>Pause</button>}
      {!live&&remaining>0&&!changed&&<button onClick={()=>apply("resume")}>Resume</button>}
      {!live&&<button disabled={!valid} onClick={()=>apply("save")}>Save draft</button>}
      <button className="po-start" disabled={!valid} onClick={()=>apply("start")}><IconPlayerPlay size={15}/>{live||remaining?"Restart countdown":"Start offer"}</button>
    </div>
    {busy&&<p role="status">Saving…</p>}{error&&<p role="alert">{error}</p>}
  </fieldset>;
}

export default function PlanOffers(){
  const [rows,set]=useState<Offer[]>([]);
  const [message,tell]=useState("Loading offers…");
  useEffect(()=>{api<Offer[]>(endpoint).then(r=>{set(r);tell("");}).catch(()=>tell("Cannot load offers. Reload to try again."));},[]);
  function replace(next:Offer){
    set(prev=>prev.map(row=>row.plan===next.plan?next:row));
    tell(names[next.plan]+(next.active?" is live.":next.ends_at?" paused.":" saved as a draft."));
  }
  return <section className="plan-offers">
    <h1>Plan offers</h1>
    <p>Set public prices before tax. Paddle checks each offer before it goes live.</p>
    <p>Pause stops new checkouts. Resume keeps the original deadline. Restart begins a new eligibility window. Times are local to your browser.</p>
    <div role="status">{message}</div>
    <div className="po-grid">{rows.map(row=><OfferPanel key={row.plan+row.version} row={row} replace={replace}/>)}</div>
  </section>;
}