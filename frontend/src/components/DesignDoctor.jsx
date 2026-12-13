import { AiCreditsDialog } from "./AiCreditsRequiredToast";
import { isAiCreditsError } from "../utils/aiCredits";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Check, ChevronRight, RotateCcw, Stethoscope, X } from "lucide-react";
import api, { listDesigns } from "../api/client";
import { retryRateLimitedRequest } from "../utils/retryRateLimitedUpload";
import { isLocalId } from "../utils/draftHelper";
import { track } from "../lib/doctorEvents";
import CachedThumbnail from "./CachedThumbnail";
import "../design-doctor.css";

const endpoint = "/api/listing-doctor";
const fields = ["title", "description", "tags"];
const labels = {title:"Title", description:"Description", tags:"Tags", keywords:"Keywords", repetition:"Low repetition", completeness:"Completeness"};
const tone = n => n >= 80 ? "good" : n >= 60 ? "fair" : "low";
const revision = d => d.image_url?.match(/[?&]v=([a-f0-9]{16})/)?.[1];
const platform = d => d.marketplace === "teepublic" ? "TeePublic" : "Redbubble";
const message = e => typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Review unavailable. Please try again.";
const text = value => Array.isArray(value) ? value.join(", ") : value;

export function listingFor(d) {
  const main = d.marketplace === "teepublic" ? d.primary_tag ?? d.main_tag : d.main_tag ?? d.primary_tag;
  return {design_id:String(d.id), marketplace:d.marketplace || "redbubble", title:d.title?.trim() || "",
    description:d.description?.trim() || "", tags:[main, d.supporting_tags].join(",").split(",").map(t => t.trim()).filter(Boolean)};
}

function problem(d) {
  if (!d?.id || isLocalId(d.id) || d.unsavedImage) return "Save the design and image first.";
  const {title,description,tags} = listingFor(d);
  if (!title || !description || !tags.length) return "Add a title, description and tags first.";
  if (title.length > 180 || description.length > 3000 || tags.length > 40 || tags.some(t => t.length > 80))
    return "Shorten this listing before checking.";
  return "";
}

function current(d, score) {
  if (!score || d.unsavedImage) return false;
  const listing = listingFor(d);
  return listing.title === score.original_title && listing.description === score.original_description &&
    JSON.stringify(listing.tags) === JSON.stringify(score.original_tags) &&
    (!revision(d) || revision(d) === score.image_revision);
}

export function DoctorThumbnail({design, userId}) {
  return <CachedThumbnail design={design} userId={userId} src={design.cdn_image_url || design.thumbnail_url || design.image_url}
    alt="" className="dd-thumb" loading="lazy"/>;
}

function Badge({design, score}) {
  const valid = current(design,score);
  return <span className={"dd-badge " + (valid ? tone(score.overall_score) : "")}>
    <Stethoscope size={14}/>{valid ? score.overall_score + "/100" : score ? "Recheck needed" : "Check listing"}
  </span>;
}

export function useDesignDoctor(userId, marketplace) {
  const [scores, setScores] = useState({});
  const [selection, select] = useState(null);
  const [revisionId, refresh] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    api.get(endpoint + "/history/scores").then(({data}) => {
      if (active) setScores(Object.fromEntries(data.map(row => [row.design_id,row])));
    }).catch(() => { if (active) setScores({}); });
    const reload = () => refresh(n=>n+1);
    window.addEventListener("doctor-history-change",reload);
    return () => {active = false; window.removeEventListener("doctor-history-change",reload);};
  }, [userId, revisionId]);
  const open = designs => select(designs.map(d => ({...d,marketplace:marketplace || d.marketplace || "redbubble"})));
  return {
    badge: d => !isLocalId(d.id) && <button className="dd-trigger" type="button" onClick={() => open([d])}>
      <Badge design={{...d,marketplace:marketplace || d.marketplace}} score={scores[d.id]}/></button>,
    bulk: designs => designs.length > 0 && <button type="button" className="dd-button" onClick={() => open(designs)}>
      <Stethoscope size={17}/> Check listings ({designs.length})</button>,
    panel: selection && <ReviewPanel designs={selection} scores={scores} userId={userId}
      close={() => {select(null); refresh(n=>n+1);}}/>,
  };
}

export function EditorDoctor({design, form, marketplace, userId, update, unsavedImage, disabled}) {
  const [open,setOpen] = useState(false);
  const [score,setScore] = useState(null);
  const [ready,setReady] = useState(false);
  useEffect(() => {
    if (!open || !design) return;
    let active = true;
    setScore(null);
    setReady(false);
    api.get(endpoint + "/history/scores").then(({data}) => {
      if (active) setScore(data.find(s => s.design_id === String(design.id)));
    }).catch(()=>{if(active) setScore(null);}).finally(()=>{if(active)setReady(true);});
    return () => {active=false;};
  },[open,design?.id]);
  if (!design) return null;
  const draft = {...design,...form,marketplace,unsavedImage};
  return <>
    <button className="dd-button" type="button" disabled={disabled} onClick={()=>setOpen(true)}>
      <Stethoscope size={17}/> Check listing</button>
    {open && <ReviewPanel key={design.id} userId={userId} designs={[draft]} loading={!ready}
      scores={{[design.id]:score}} close={()=>{setOpen(false);setReady(false);window.dispatchEvent(new Event("doctor-history-change"));}}
      apply={patch => {
        const {tags,...copy} = patch;
        if (tags) {
          copy[marketplace === "teepublic" ? "primary_tag" : "main_tag"] = tags[0] || "";
          copy.supporting_tags = tags.slice(1).join(", ");
        }
        update(copy);
      }}/>}
  </>;
}

function ReviewPanel({designs,scores,userId,apply,close,loading=false}) {
  const dialog = useRef(null);
  const stop = useRef(false);
  const running = useRef(false);
  const [busy,status] = useState("");
  const [pending,setPending] = useState(null);
  const [outOfCredits, setOutOfCredits] = useState(false);
  const [errors,fail] = useState({});
  const [reports,save] = useState({});
  const [lastScore,record] = useState(null);

  const [notice,notify] = useState("");
  const bulk = designs.length > 1;
  const [focus,choose] = useState(bulk ? null : designs[0].id);
  const d = designs.find(item => item.id === focus);
  const valid = designs.filter(item => !problem(item));
  const result = reports[focus];
  const previous = scores[focus];
  const [original,remember] = useState(null);
  const eligible = valid.filter(item=>!reports[item.id] || reports[item.id].prior);
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>{stop.current=true;node.close();};
  },[]);
  useEffect(()=>{
    if (loading || !previous || result || !focus) return;
    let active=true;
    setPending(focus);
    api.get(endpoint+"/history/"+previous.id).then(({data})=>{
      if (active) save(old=>old[focus] ? old : {...old,[focus]:{...data.analysis_result,history_id:data.id,
        source:{title:data.original_title,description:data.original_description,tags:data.original_tags}, prior:true}});
    }).catch(()=>{if(active) fail(old=>({...old,[focus]:"Could not open the saved report."}));}).finally(()=>{if(active)setPending(null);});
    return ()=>{active=false;setPending(null);};
  },[focus,previous,loading,result]);
  async function run(items) {
    if (running.current || !items.length) return;
    running.current=true;
    stop.current=false;
    notify("");
    record(result?.overall_score ?? previous?.overall_score);
    try {
      for (const [i,item] of items.entries()) {
        if (stop.current) break;
        const source=listingFor(item);
        const label="Checking " + (i+1) + " of " + items.length;
        status(label);
        fail(old=>({...old,[item.id]:""}));
        track("listing_analysis_started");
        try {
          const {data}=await retryRateLimitedRequest(()=>api.post(endpoint+"/analyze",source,{timeout:150000}),{
            stopped:()=>stop.current,
            onWait:s=>status(s ? "Rate limit · retry in "+s+"s" : label),
          });
          save(old=>({...old,[item.id]:{...data,source}}));
          track("listing_analysis_completed");
          if (data.history_id) track("listing_analysis_saved");
        } catch(e) {
          if (stop.current) break;
          track("listing_analysis_failed");
          if (isAiCreditsError(e)) {
            fail(old=>({...old,[item.id]:"Out of AI credits"}));
            setOutOfCredits(true);
            break;
          }
          fail(old=>({...old,[item.id]:message(e)}));
          if ([401,402,403,429,503].includes(e.response?.status) || !e.response) break;
        }
      }
    } finally {status("");running.current=false;}
  }
  function change(keys) {
    if (!original) remember(d);
    apply(Object.fromEntries(keys.map(k=>[k,result.optimized[k]])));
    notify("Draft updated. Save in the editor when ready.");
  }
  const changed = result && (result.prior ? !current(d,previous) :
    fields.some(k=>text(result.source[k])!==text(listingFor(d)[k])));
  const score=result?.overall_score;
  return createPortal(<dialog onClick={e=>e.stopPropagation()} className="dd-panel" ref={dialog} aria-label="Listing Doctor"
    onCancel={e=>{e.preventDefault();if(!running.current)close();}}>
    <header><span><Stethoscope size={21}/> Listing Doctor</span>
      <button type="button" disabled={!!busy} onClick={close} aria-label="Close review"><X size={20}/></button></header>
    <div className="dd-body">
      {outOfCredits && <AiCreditsDialog onDismiss={() => setOutOfCredits(false)} />}
      {bulk && d && <button type="button" onClick={()=>choose(null)}>← All selected designs</button>}
      {!d ? <>
        <h2>Check {designs.length} listings</h2>
        <p>Each check compares your artwork with its listing. Reports save to history. Your designs stay unchanged.</p>
        <div className="dd-list">{designs.map(item=><button type="button" key={item.id} disabled={!!busy} onClick={()=>choose(item.id)}>
          <DoctorThumbnail design={item} userId={userId}/><span><strong>{item.title || item.filename}</strong>
          <small>{problem(item) || errors[item.id] || (reports[item.id] ? (reports[item.id].history_id ? "Saved" : "Not saved") : platform(item))}</small></span>
          {reports[item.id] && <b>{reports[item.id].overall_score}/100</b>}<ChevronRight size={17}/></button>)}</div>
      </> : <>
        <div className="dd-design"><DoctorThumbnail design={d} userId={userId}/><span><small>{platform(d)}</small>
          <strong>{d.title || d.filename}</strong></span></div>
        {problem(d) && <p role="alert">{problem(d)}</p>}
        {errors[focus] && <p role="alert">{errors[focus]}</p>}
        {loading || pending === focus ? <p className="dd-busy" role="status">Looking up saved checks…</p> : !result ? <>
          <h2>Does the copy fit the artwork?</h2>
          <p>Check the image, wording and tags together. Get six scores and suggested edits without changing your design.</p>
          <p>{d.description}</p><small>{listingFor(d).tags.join(" · ")}</small>
        </> : <>
          {changed && <p className="dd-note">This report reflects an earlier version. Recheck for a current score.</p>}
          {!result.history_id && <p role="alert">This report could not be saved. Copy your edits before closing.</p>}
          <div className={"dd-quality "+tone(score)}>
            <div className="dd-ring" style={{"--score":score+"%"}}><strong>{score}<small>/100</small></strong></div>
            <div>{Object.entries(labels).map(([k,label])=><div key={k}><span>{label}</span>
              <progress max={100} value={result.scores[k]}/><b>{result.scores[k]}</b></div>)}</div>
          </div>
          {!bulk && lastScore != null && !result.prior && score>lastScore && <p className="dd-win">✦ Up {score-lastScore} points since the last check</p>}
          {[["What works",result.positives],["Issues",result.problems],["Suggested changes",result.recommendations]].map(([heading,items])=>
            items.length>0 && <section key={heading}><h3>{heading}</h3><ul>{items.map((v,i)=><li key={i}>{v}</li>)}</ul></section>)}
          <h2>Compare edits</h2>
          {fields.map(k=><section className="dd-edit" key={k}>
            <h3>{labels[k]}</h3><small>Checked</small><p>{text(result.source[k])}</p>
            <small>Suggested</small><p>{text(result.optimized[k])}</p>
            {apply ? <button type="button" disabled={!!busy} onClick={()=>change([k])}><Check size={14}/> Apply {k}</button> :
              <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(text(result.optimized[k]));notify("Copied "+k);}catch{notify("Select the suggestion to copy it manually.");}}}>Copy {k}</button>}
          </section>)}
          {!apply && <p>Open this design in the editor and select Check listing to apply suggestions to a draft.</p>}
        </>}
      </>}
    </div>
    <footer>
      {notice && <small role="status">{notice}</small>}
      {busy ? <><div className="dd-busy" role="status">{busy}</div>
        {bulk && <button type="button" onClick={()=>{stop.current=true;status("Stopping after this check…");}}>Stop after current</button>}</> : <>
        {original && <button type="button" onClick={()=>{
          const primary=d.marketplace==="teepublic"?"primary_tag":"main_tag";
          apply({title:original.title,description:original.description,[primary]:original[primary],supporting_tags:original.supporting_tags});
          remember(null); notify("Original draft restored.");
        }}><RotateCcw size={15}/> Undo changes</button>}
        {apply && result && <button type="button" className="dd-solid" onClick={()=>change(fields)}>Apply all improvements</button>}
        {d ? <button type="button" disabled={loading || pending===focus || !!problem(d)} className={apply&&result?"":"dd-solid"} onClick={()=>run([d])}>
          {result?"Recheck":"Check listing"} · 1 credit <ArrowRight size={16}/></button> :
          eligible.length ? <button type="button" className="dd-solid" onClick={()=>run(eligible)}>
            Check {eligible.length} · {eligible.length} credit{eligible.length===1?"":"s"}</button> : <small>No more eligible listings.</small>}
      </>}
    </footer>
  </dialog>,document.body);
}

export function DesignPicker({userId,onPick}) {
  const [rows,setRows]=useState(null);
  const [error,setError]=useState(false);
  const [search,filter]=useState("");
  const [market,setMarket]=useState("");
  const [selected,select]=useState([]);
  const [attempt,retry]=useState(0);
  const doctor=useDesignDoctor(userId);
  useEffect(()=>{
    let active=true;
    setError(false);
    listDesigns().then(data=>{if(active)setRows(data.designs);}).catch(()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[attempt,userId]);
  if(error) return <button type="button" className="dd-button" onClick={()=>retry(n=>n+1)}>Retry loading designs</button>;
  if(!rows) return <p role="status">Loading your designs…</p>;
  const items=rows.filter(d=>(!market || (d.marketplace||"redbubble")===market) &&
    [d.title,d.filename,d.supporting_tags].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="dd-picker">
    <div><input type="search" aria-label="Search designs" placeholder="Search title, filename or tags" value={search} onChange={e=>filter(e.target.value)}/>
      <select aria-label="Choose marketplace" value={market} onChange={e=>setMarket(e.target.value)}>
        <option value="">All marketplaces</option><option value="redbubble">Redbubble</option><option value="teepublic">TeePublic</option>
      </select>{doctor.bulk(rows.filter(d=>selected.includes(d.id)))}</div>
    <div>{items.map(d=><article key={d.id}>
      <input type="checkbox" checked={selected.includes(d.id)} aria-label={"Select "+(d.title||d.filename)}
        onChange={e=>select(e.target.checked?[...selected,d.id]:selected.filter(id=>id!==d.id))}/>
      <button type="button" onClick={()=>onPick(d)}><DoctorThumbnail design={d} userId={userId}/><strong>{d.title||d.filename}</strong>
        <small>{platform(d)} · Use listing →</small></button>{doctor.badge(d)}
    </article>)}</div>
    {!items.length && <p>{rows.length?"No matching designs.":"Your saved PodPilot designs will appear here."}</p>}
    {doctor.panel}
  </section>;
}
