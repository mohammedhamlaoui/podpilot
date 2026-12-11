import { useEffect, useRef, useState } from "react";
import { ChartColumnIncreasing, Copy, Sparkles, Gift, CreditCard, Zap, FileText } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import api from "../api/client";
import { useSeo } from "../utils/useSeo";
import { pendingReview, track } from "../lib/doctorEvents";
import { LogoMark } from "./LandingPage";
import "../listing-doctor.css";

export const doctorMeta = {
  canonicalPath: "/listing-doctor",
  canonicalUrl: "https://podpilot.space/listing-doctor",
  seoTitle: "Free POD Listing SEO Checker | PodPilot Listing Doctor",
  seoDescription: "Analyze your Redbubble and TeePublic listings with AI. Improve titles, descriptions and tags with actionable recommendations using PodPilot Listing Doctor.",
  schemaGraph: [],
};

const empty = { marketplace: "redbubble", title: "", description: "", tags: "" };
const example = {
  title: "Funny Cat Shirt for Cat Lovers",
  description: "A sleepy orange cat hugs a coffee mug. A funny gift for cat lovers, cat owners and cat moms.",
  tags: "cat shirt, funny cat, cat lover, coffee, orange cat",
};
const fields = [["title", "Listing title", 180], ["description", "Description", 3000], ["tags", "Tags", 3278]];
const platforms = { redbubble: "Redbubble", teepublic: "TeePublic" };
const endpoint = "/api/listing-doctor";
const editable = listing => ({ ...listing, tags: listing.tags.join(", ") });
const split = value => value.split(",").map(tag => tag.trim()).filter(Boolean);

function Fields({ value, change, optimized = false }) {
  const [message, setMessage] = useState("");
  async function copy(key) {
    try {
      await navigator.clipboard.writeText(value[key]);
      track("listing_optimized_content_copied");
      setMessage("Copied " + key + ".");
    } catch { setMessage("Select the text and copy it manually."); }
  }
  return <>
    {fields.map(([key, label, max]) => {
      const Input = key === "title" ? "input" : "textarea";
      const id = (optimized ? "optimized-" : "original-") + key;
      return <div className="ld-field" key={key}>
        <div><label htmlFor={id}>{optimized ? "Optimized " + key : label}</label>
          <small>{key === "tags" ? split(value.tags).length + "/40 tags" : value[key].length + "/" + max}</small>
          {optimized && <button type="button" onClick={() => copy(key)} aria-label={"Copy " + key}><Copy size={15}/> Copy</button>}
        </div>
        <Input id={id} rows={key === "description" ? 4 : 2} required maxLength={max}
          placeholder={example[key]} value={value[key]}
          onChange={event => { setMessage(""); change({ ...value, [key]: event.target.value }); }}/>
        {key === "tags" && <small>Separate tags with commas. {value.marketplace === "teepublic" && "Put your main tag first."}</small>}
      </div>;
    })}
    <span role="status">{message}</span>
  </>;
}

function Meter({ score }) {
  return <div className="ld-meter"><strong>{score}</strong> /100<progress value={score} max="100" aria-label="Overall quality"/></div>;
}

function Preview() {
  return <aside className="ld-preview">
    <span className="ld-chip">What you’ll get</span>
    {[[ChartColumnIncreasing, "A clear quality breakdown", "See where your listing is strong and where it needs work."],
      [Sparkles, "Specific improvements", "Find missing keywords and cut repeated phrases."],
      [Copy, "Ready-to-copy suggestions", "Edit the suggested wording before you publish."]].map(([Icon, title, text]) =>
        <div className="ld-feature" key={title}><Icon/><div><h3>{title}</h3>{text}</div></div>)}
    <div className="ld-feature ld-sample"><FileText/><div><b>Example report</b><Meter score={86}/><small>Illustrative preview only</small></div></div>
  </aside>;
}

function Feedback({ listing, report }) {
  const tags = listing.tags.map(t => t.toLowerCase());
  return <section>
    <h2>{platforms[listing.marketplace]} · AI review</h2>
    <p>{listing.title}</p>
    <Meter score={report.overall_score}/>
    <div className="ld-scores">{Object.entries(report.scores).map(([key, value]) =>
      <div key={key}><b>{key === "repetition" ? "Low repetition" : key}</b><span>{value}/100</span><progress max="100" value={value} aria-label={key}/></div>)}</div>
    <h3>Measured checks</h3>
    <p>{listing.title.length} title characters · {listing.description.length} description characters · {tags.length} tags · {tags.length - new Set(tags).size} duplicate tags</p>
    {listing.marketplace === "redbubble" ?
      <p><a href="https://help.redbubble.com/hc/en-us/articles/360047166432-How-do-I-tag-my-designs" target="_blank" rel="noreferrer">Redbubble tag limits</a> · 15 tags, 50 characters each.
        {tags.length > 15 && " Remove " + (tags.length - 15) + " excess tags."}
        {tags.some(tag => Array.from(tag).length > 50) && " Shorten tags over 50 characters."}</p> :
      <p><a href="https://www.teepublic.com/blog/tagging-101" target="_blank" rel="noreferrer">TeePublic tagging guide</a> · Use the first suggestion as your main tag and review the rest as supporting tags.</p>}
    <p>Scores and edits are AI opinions. They do not predict rankings or represent verified marketplace requirements.</p>
    {[["What works", report.positives], ["Problems detected", report.problems], ["What to change", report.recommendations]].map(([label, notes]) =>
      <div key={label}><h3>{label}</h3>{notes.length ? <ul>{notes.map((note, i) => <li key={i}>{note}</li>)}</ul> : <p>No specific issues flagged.</p>}</div>)}
  </section>;
}

export default function ListingDoctor() {
  const { user, loading } = useAuth();
  return <DoctorPage key={user?.id || "guest"} user={user} loading={loading}/>;
}

function DoctorPage({ user, loading }) {
  const [form, setForm] = useState(empty);
  const [review, setReview] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const viewed = useRef(false);
  const panel = useRef(null);
  useSeo({ title: doctorMeta.seoTitle, description: doctorMeta.seoDescription, canonical: doctorMeta.canonicalPath });

  function show(listing, report, stored = false) {
    setForm(editable(listing));
    setReview({ listing, report });
    setDraft(editable({ ...report.optimized, marketplace: listing.marketplace }));
    setSaved(stored);
    panel.current?.focus();
  }

  useEffect(() => {
    if (loading) return;
    if (!viewed.current) track("listing_doctor_view");
    viewed.current = true;
    let active = true;
    const params = new URLSearchParams(location.search);
    const id = params.get("id");
    if (id && user) {
      setBusy("Opening saved review…");
      api.get(endpoint + "/history/" + encodeURIComponent(id)).then(({data}) => {
        if (active) show({ title: data.original_title, description: data.original_description,
          tags: data.original_tags, marketplace: data.marketplace }, data.analysis_result, true);
      }).catch(() => { if (active) setError("Could not open this saved analysis."); })
        .finally(() => { if (active) setBusy(""); });
    } else if (params.has("resume") && user) {
      const entry = pendingReview();
      if (entry) show(entry.listing, entry.report);
      else setError("This temporary review expired. Run a new check below.");
    } else if (id || params.has("resume")) setError("Please log in to open your review.");
    return () => { active = false; };
  }, [loading, user?.id]);

  async function run(event) {
    event.preventDefault();
    const source = review ? draft : form;
    const listing = { ...source, title: source.title.trim(), description: source.description.trim(), tags: split(source.tags) };
    if (!listing.title || !listing.description || !listing.tags.length || listing.tags.length > 40 || listing.tags.some(t => t.length > 80)) {
      setError("Enter a title, description and 1–40 tags of up to 80 characters each.");
      return;
    }
    setBusy("Reviewing your listing…");
    setError("");
    track("listing_analysis_started");
    try {
      const {data} = await api.post(endpoint + "/analyze", listing);
      show(listing, data);
      history.replaceState(null, "", "/listing-doctor");
      track("listing_analysis_completed");
    } catch (e) {
      const detail = e.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Could not analyze your listing. Please try again.");
      track("listing_analysis_failed");
    } finally { setBusy(""); }
  }

  async function save() {
    setBusy("Saving…");
    setError("");
    const { overall_score, ...report } = review.report;
    try {
      const {data} = await api.post(endpoint + "/history", { listing: review.listing, report });
      setSaved(true);
      track("listing_analysis_saved");
      history.replaceState(null, "", "/listing-doctor?id=" + data.id);
      try { sessionStorage.removeItem("doctorDraft"); } catch { /* Optional */ }
    } catch { setError("Could not save your analysis. Please try again."); }
    finally { setBusy(""); }
  }

  function signup() {
    track("listing_signup_clicked");
    try {
      const expires = Date.now() + 3600000;
      sessionStorage.doctorSignup = String(expires);
      if (review) sessionStorage.doctorDraft = JSON.stringify({ ...review, expires });
    } catch { /* Private browsing may disable storage. */ }
  }

  return <div className="listing-doctor">
    <header><LogoMark/><nav><a href="#how">How it works</a><a href="/redbubble-automation-tool">For Redbubble</a><a href="/teepublic-automation-tool">For TeePublic</a></nav>
      {user ? <a className="ld-primary" href="/dashboard">Dashboard</a> : <div><a href="/login">Log in</a><a className="ld-primary" href="/signup" onClick={signup}>Create free account</a></div>}
    </header>
    <main>
      <div className="ld-hero">
        <span className="ld-chip">Free POD listing checker</span>
        <h1>Listing <em>Doctor</em></h1>
        <p>Make your Print-on-Demand listings better with AI.</p>
        <div><span><Gift/>Free first analysis</span><span><CreditCard/>No card needed</span><span><Zap/>Two marketplaces</span></div>
      </div>
      <article ref={panel} tabIndex={-1} aria-busy={!!busy}>
        <div className="ld-steps"><button disabled={!!busy} className={!review ? "current" : ""} onClick={() => { setReview(null); setError(""); history.replaceState(null, "", "/listing-doctor"); }}><b>1</b>{review ? "Edit original" : "Add your listing"}</button>
          <span className={review ? "current" : ""}><b>2</b>Review improvements</span></div>
        <div className="ld-columns">
          {review && <Feedback {...review}/>}
          <form onSubmit={run}>
            <fieldset disabled={!!busy || loading}>
              {review ? <h2>Optimized listing</h2> : <>
                <legend>Marketplace</legend>
                <div className="ld-platforms">{Object.entries(platforms).map(([key, label]) =>
                  <button type="button" key={key} aria-pressed={form.marketplace === key} onClick={() => setForm({...form, marketplace:key})}>
                    <b>{key === "redbubble" ? "RB" : "TP"}</b>{label}</button>)}</div>
              </>}
              <Fields key={review ? "optimized" : "original"} value={review ? draft : form} change={review ? setDraft : setForm} optimized={!!review}/>
              <div className="ld-actions"><button className="ld-primary" type="submit"><Sparkles size={18}/>{review ? "Analyze optimized listing" : "Analyze Listing"}</button>
                {!review && <><button type="button" onClick={() => { setForm({...form, ...example}); setError(""); }}>Try an example</button>
                <button type="button" onClick={() => { setForm(empty); setError(""); }}>Clear form</button></>}
              </div>
              <small>{user ? "Each check uses one AI credit and requires marketplace access." : "Your first analysis is free. No account needed. Daily limits apply."}</small>
              {review && user && <p><button type="button" disabled={saved} onClick={save}>{saved ? "Saved to dashboard" : "Save original AI report"}</button> · <a href="/dashboard">History</a></p>}
            </fieldset>
            {busy && <p role="status" className="ld-busy">{busy}</p>}
            {error && <p role="alert">{error} <a href={user ? "/pricing" : "/login"}>{user ? "View plans" : "Log in"}</a></p>}
            {review && !user && <div className="ld-cta"><h3>Save your analysis and optimize more listings with PodPilot.</h3>
              <a className="ld-primary" href="/signup" onClick={signup}>Create free account</a>
              <p>Return to your dashboard in this tab within an hour to save this report. Further account checks need marketplace access and AI credits.</p></div>}
            {review && <p><a href={"/" + review.listing.marketplace + "/import"}>Import your designs</a> and automate uploads with an eligible <a href="/pricing">plan</a>.</p>}
          </form>
          {!review && <Preview/>}
        </div>
      </article>
      <section id="how"><h2>How Listing Doctor works</h2>
        <p>Paste your listing, review six quality scores, then copy the edits that fit your design.</p>
        <div><section><h3>Just getting started?</h3>See how to describe your artwork and choose relevant tags in plain language.</section>
        <section><h3>Already selling?</h3>Check for repetition and compare saved versions as you refine your listings.</section></div>
      </section>
    </main>
  </div>;
}
