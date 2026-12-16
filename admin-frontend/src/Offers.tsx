import { useEffect, useState } from "react";
import { IconSend, IconSearch, IconCheck, IconX } from "@tabler/icons-react";
import { api, Page } from "./api";
import "./offers.css";

type Customer = { id:string; email:string; full_name?:string };
type Offer = { email:string; plan:string; percent:number; created_at:string; status:string };
const names:Record<string,string> = {teepublic:"TeePublic",redbubble:"Redbubble",all_platforms:"All Platforms"};
const url="/api/admin/offers";
const errorText=(e:unknown)=>e instanceof Error?e.message:"Request failed.";

export default function Offers(){
  const [query,search]=useState("");
  const [matches,list]=useState<Customer[]>([]);
  const [hint,explain]=useState("");
  const [customer,pick]=useState<Customer>();
  const [plan,choose]=useState("teepublic");
  const [amount,discount]=useState("50");
  const [agreed,confirm]=useState(false);
  const [busy,lock]=useState(false);
  const [notice,report]=useState("");
  const [history,show]=useState<Offer[]>();
  const [preview,display]=useState<{key:string;html:string;subject:string}>();
  const [refresh,update]=useState(0);
  const percent=Number(amount);
  const valid=Number.isInteger(percent)&&percent>0&&percent<100;
  const key=JSON.stringify({user_id:customer?.id,email:customer?.email,plan,percent});
  const current=preview?.key===key?preview:null;

  useEffect(()=>{
    if(customer || query.trim().length<2) return;
    let active=true;
    const id=setTimeout(()=>{
      api<Page<Customer>>("/api/admin/users?page=1&page_size=10&search="+encodeURIComponent(query.trim()))
        .then(data=>{
          if(!active)return;
          const rows=data.items.filter(user=>user.email);
          list(rows);explain(rows.length?"":"No matching account.");
        }).catch(e=>{if(active)explain(errorText(e));});
    },350);
    return ()=>{active=false;clearTimeout(id);};
  },[query,customer]);

  useEffect(()=>{
    if(!customer||!valid)return;
    let active=true;
    const timer=setTimeout(()=>{
      api<{html:string;subject:string}>(url+"/preview",{method:"POST",body:key})
        .then(p=>{if(active)display({...p,key});})
        .catch(e=>{if(active)report(errorText(e));});
    },200);
    return ()=>{active=false;clearTimeout(timer);};
  },[key,customer,valid]);

  useEffect(()=>{
    let active=true;
    api<{items:Offer[]}>(url).then(r=>{if(active)show(r.items);})
      .catch(()=>{if(active)show(undefined);});
    return ()=>{active=false;};
  },[refresh]);

  function reset(){
    confirm(false);report("");display(undefined);
  }
  function recipient(user?:Customer){
    reset();pick(user);search("");list([]);explain("");
  }
  async function send(){
    if(!customer||!current||!agreed||busy)return;
    lock(true);report("");
    try{
      await api(url+"/send",{method:"POST",body:JSON.stringify({...JSON.parse(key),request_id:crypto.randomUUID(),consent:true})});
      recipient();
      report("Resend accepted the "+percent+"% offer for "+customer.email+".");
    }catch(e){report(errorText(e));}
    finally{lock(false);confirm(false);update(n=>n+1);}
  }

  return <section className="direct">
    <h1>Send offer</h1>
    <p>Send a personal first-month discount to one registered customer.</p>
    <div className="direct-columns">
      <fieldset disabled={busy}>
        <label htmlFor="offer-user">Recipient</label>
        {customer?<button className="direct-chip" onClick={()=>recipient()} aria-label={"Remove "+customer.email}><IconCheck size={18}/>{customer.email}<IconX size={17}/></button>:
        <div className="direct-search"><IconSearch size={18}/><input autoComplete="off" id="offer-user" placeholder="Search by email" value={query} onChange={e=>{search(e.target.value);list([]);explain(e.target.value.trim().length>=2?"Searching…":"");report("");}}/></div>}
        {hint&&<small role="status">{hint}</small>}
        {matches.map(user=><button className="direct-chip" key={user.id} onClick={()=>recipient(user)}>{user.email}</button>)}
        <label htmlFor="offer-plan">Monthly plan</label>
        <select id="offer-plan" value={plan} onChange={e=>{reset();choose(e.target.value);}}>
          {Object.entries(names).map(([v,n])=><option key={v} value={v}>{n}</option>)}
        </select>
        <label htmlFor="offer-rate">First month off</label>
        <div className="direct-rates">
          {[25,50,75].map(n=><button key={n} aria-pressed={percent===n} onClick={()=>{if(percent!==n){reset();discount(String(n));}}}>{n}%</button>)}
          <input type="number" id="offer-rate" aria-label="Custom percentage" min={1} max={99} placeholder="Custom" value={amount} onChange={e=>{discount(e.target.value);confirm(false);report("");}}/>
        </div>
        <small>{valid?"Custom discounts from 1 to 99%. Regular price from month two.":"Enter a whole number from 1 to 99."}</small>
        <p>Sending replaces this account’s previous unclaimed offer and stops its automated reminders.</p>
        <label className="direct-consent"><input type="checkbox" checked={agreed} disabled={!current} onChange={e=>confirm(e.target.checked)}/>This customer explicitly agreed to receive offers from PodPilot.</label>
        <button className="direct-send" disabled={!current||!agreed||busy} onClick={send}><IconSend size={18}/>{busy?"Sending…":valid?"Send "+percent+"% offer":"Send offer"}</button>
        <p role="status">{notice}</p>
      </fieldset>
      <article><strong>Inbox preview</strong>
        {current?<><p>{current.subject}</p><iframe title="Personal offer preview" sandbox="" srcDoc={current.html}/></>:
          <div className="direct-empty"><b>{valid?percent+"% off":"Custom offer"}</b>{names[plan]} · First month<p>{!customer?"Choose a customer to preview the email.":valid?"Preparing preview…":"Check the discount amount."}</p></div>}
      </article>
    </div>
    <article><h2>Recent offers</h2><p>Accepted means Resend received the request. Delivery is confirmed separately.</p>
      {!history?"History unavailable.":!history.length?"No manual offers yet.":<div style={{overflowX:"auto"}}><table><thead><tr>{["Recipient","Plan","Discount","Requested","Status"].map(v=><th key={v}>{v}</th>)}</tr></thead>
      <tbody>{history.map(row=><tr key={row.created_at+row.email}><td>{row.email}</td><td>{names[row.plan]}</td><td>{row.percent}%</td><td>{new Date(row.created_at).toLocaleString()}</td><td>{row.status}</td></tr>)}</tbody></table></div>}
    </article>
  </section>;
}