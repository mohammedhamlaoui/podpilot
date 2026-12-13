import { AiCreditsDialog } from "./AiCreditsRequiredToast";
import { isAiCreditsError } from "../utils/aiCredits";
import { readConsent } from "../lib/consent";
import { DesignPicker, DoctorThumbnail, listingFor } from "./DesignDoctor";
import ThemeToggle from "./ThemeToggle";
import GuestChallenge from "./GuestChallenge";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, Sparkles, ArrowLeft, WandSparkles, RotateCcw, LoaderCircle, Heart } from "lucide-react";
import AccountPlaceholder from "./AccountPlaceholder";
import { useAuth } from "../auth/AuthContext";
import api from "../api/client";
import { useSeo } from "../utils/useSeo";
import { pendingReview, track } from "../lib/doctorEvents";
import { LogoMark } from "./LandingPage";
import "../listing-doctor.css";

export const doctorMeta = {
  canonicalPath: "/listing-doctor",
  canonicalUrl: "https://podpilot.space/listing-doctor",
  seoTitle: "Redbubble & TeePublic SEO Tool to Reach More Buyers | PodPilot",
  seoDescription: "Improve your Redbubble and TeePublic listings with AI. Optimize titles, descriptions and tags to help relevant shoppers discover your designs. Try PodPilot free.",
  schemaGraph: [{
    "@type": "WebApplication",
    "@id": "https://podpilot.space/listing-doctor#app",
    name: "PodPilot Listing Doctor",
    url: "https://podpilot.space/listing-doctor",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    publisher: { "@id": "https://podpilot.space/#organization" },
    description: "An AI listing SEO checker for Redbubble and TeePublic titles, descriptions, tags and saved artwork.",
    offers: { "@type": "Offer", name: "First guest analysis", price: "0", priceCurrency: "USD" },
  }],
};

const doctorSchema = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": "https://podpilot.space/#organization", name: "PodPilot", url: "https://podpilot.space/" },
    ...doctorMeta.schemaGraph,
  ],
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
        <Input id={id} rows={key === "description" ? (optimized ? 6 : 3) : 2} required maxLength={max}
          placeholder={key === "description" ? "Describe your design and who it’s for…" : key === "tags" ? "orange cat, coffee, cat lover" : "e.g. Sleepy Cat Coffee Club"} value={value[key]}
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

function DoctorCat({ ready }) {
  return <svg className="ld-cat" viewBox="0 0 310 184" aria-hidden="true">
    <ellipse cx="153" cy="170" rx="119" ry="9" fill="#ddd1f5"/>
    <g fill="#ffc76d" className="ld-stars">
      <path d="M56 26Q57 43 71 44Q57 46 56 62Q54 46 40 44Q54 42 56 26M244 12Q246 25 256 26Q246 27 244 40Q243 27 232 26Q243 25 244 12"/>
      <path fill="#a286e6" d="M30 90Q31 100 40 101Q31 102 30 113Q29 102 20 101Q29 100 30 90"/>
    </g>
    <g stroke="#493859" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
      <path fill="#fffaf0" d="M105 163Q96 100 154 102Q211 100 206 165Z"/>
      <path fill="#a4e0ce" d="M127 127L155 165L180 125"/>
      <g className="ld-head">
        <path fill="#fffaf0" d="M87 71Q82 22 96 17Q104 13 132 38Q156 32 177 38Q207 12 216 18Q227 24 222 72C256 138 194 142 154 142S54 136 87 71Z"/>
        <path fill="#ffb5ad" stroke="none" d="M98 57Q94 29 101 31L119 46ZM193 46L210 31Q216 31 212 57Z"/>
        <path fill="#f3bd82" stroke="none" d="M134 39Q139 65 146 40L150 38Q155 69 162 38L168 39Q171 59 177 40Q156 34 134 39"/>
        <g fill="#ffb7b2" stroke="none"><ellipse cx="106" cy="108" rx="12" ry="7"/><ellipse cx="201" cy="108" rx="12" ry="7"/></g>
        <g className="ld-eyes" fill="#493859" stroke="none">
          {ready ? <path d="M111 94q8-14 16 0M180 94q8-14 16 0" fill="none" stroke="#493859" strokeWidth="5"/> : <>
            <ellipse cx="119" cy="91" rx="6" ry="8"/><ellipse cx="188" cy="91" rx="6" ry="8"/>
            <circle cx="121" cy="88" r="2" fill="white"/><circle cx="190" cy="88" r="2" fill="white"/>
          </>}
        </g>
        <path fill="#493859" d="M151 99h6l-3 3Z"/>
        <path fill="none" d="M154 102q-6 10-13 3m13-3q6 10 13 3M85 97l-18-4m17 13-16 4m154-13 17-4m-16 13 15 4"/>
        <g transform="rotate(-8 153 30)">
          <rect x="129" y="12" width="49" height="33" rx="10" fill="white"/>
          <path stroke="#e78b94" strokeWidth="6" d="M154 21v15m-8-7h16"/>
        </g>
      </g>
      <g className="ld-lens">
        <path strokeWidth="14" d="M218 120l34 39"/><path stroke="#9674df" strokeWidth="8" d="M218 120l34 39"/>
        <circle cx="195" cy="91" r="38" fill="none"/>
        <circle cx="195" cy="91" r="34.5" fill="none" stroke="#c2aff8" strokeWidth="4"/>
        <circle cx="195" cy="91" r="31" fill="#cfedff" fillOpacity=".35"/>
        <path d="M174 81q4-9 15-11" stroke="white" strokeWidth="5" fill="none"/>
      </g>
      <path fill="#fffaf0" d="M91 166c-6-30 38-31 38-3q0 9-17 8-20 1-21-5ZM202 158q7-24 25-12 17 13 1 23-26 8-26-11Z"/>
      <path d="M103 170v-6m12 6v-6m98 6-1-6m12 5-2-6"/>
    </g>
  </svg>;
}

function Preview({ form, busy }) {
  const checks = [
    ["Listing title", form.title.trim()],
    ["Description", form.description.trim()],
    ["Tags", split(form.tags).length],
  ];
  const count = checks.filter(([, done]) => done).length;
  return <aside className="ld-preview">
    <DoctorCat ready={count === 3}/>
    <div className="ld-note">
      <h2>{busy ? "Taking a closer look…" : count === 3 ? "Ready for a checkup!" : "Let’s check your listing"}</h2>
      <p>Get a score for six areas, practical tips and a rewrite you can edit and copy.</p>
    </div>
    <div className="ld-list">
      <div><strong>Listing checklist</strong><small>{count} of 3</small></div>
      {checks.map(([name, done]) => <div key={name}><span className={done ? "ld-done" : ""}>{!!done && <Check size={14}/>}</span>{name}</div>)}
    </div>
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
  const [outOfCredits, setOutOfCredits] = useState(false);
  const [picker, setPicker] = useState(false);
  const [picked, setPicked] = useState(null);
  const [linked, link] = useState(null);
  const [challenge, setChallenge] = useState("");
  const [challengeId, resetChallenge] = useState(0);
  const [form, setForm] = useState(() => {
    if (typeof window === "undefined" || new URLSearchParams(location.search).get("from") !== "trends") return empty;
    try {
      return JSON.parse(sessionStorage.getItem("pod-trend-listing")) || empty;
    } catch { return empty; }
  });
  useEffect(() => {
    try { sessionStorage.removeItem("pod-trend-listing"); } catch {}
  }, []);
  const [review, setReview] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const viewed = useRef(false);
  const panel = useRef(null);
  useSeo({ title: doctorMeta.seoTitle, description: doctorMeta.seoDescription, canonical: doctorMeta.canonicalPath, jsonLd: doctorSchema });

  useEffect(() => {
    function recordView() {
      if (!viewed.current && readConsent()?.analytics) {
        viewed.current = true;
        track("listing_doctor_view");
      }
    }
    recordView();
    window.addEventListener("podpilot:consent-change", recordView);
    return () => window.removeEventListener("podpilot:consent-change", recordView);
  }, []);

  function show(listing, report, stored = false) {
    setForm(editable(listing));
    setReview({ listing, report });
    setDraft(editable({ ...report.optimized, marketplace: listing.marketplace }));
    setSaved(stored);
    panel.current?.focus();
  }

  useEffect(() => {
    if (loading) return;

    let active = true;
    const params = new URLSearchParams(location.search);
    const id = params.get("id");
    if (id && user) {
      setBusy("Opening saved review…");
      api.get(endpoint + "/history/" + encodeURIComponent(id)).then(({data}) => {
        if (active) { link(data.design_id || null); show({ title: data.original_title, description: data.original_description,
          tags: data.original_tags, marketplace: data.marketplace }, data.analysis_result, true); }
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
    if (busy || loading || (!user && !challenge)) return;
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
      const {data} = await api.post(endpoint + "/analyze", linked ? {...listing,design_id:linked} : listing, {
        headers: user ? {} : { "X-Turnstile-Token": challenge },
        timeout: linked ? 150000 : 65000,
      });
      const { history_id, ...report } = data;
      show(listing, report, Boolean(history_id));
      if (history_id) track("listing_analysis_saved");
      if (history_id === null) setError("Your report is ready, but autosave failed. Use Save original AI report to retry.");
      history.replaceState(null, "", history_id ? "/listing-doctor?id=" + history_id : "/listing-doctor");
      track("listing_analysis_completed");
    } catch (e) {
      const detail = e.response?.data?.detail;
      if (user && isAiCreditsError(e)) setOutOfCredits(true);
      else setError(typeof detail === "string" ? detail : "Could not analyze your listing. Please try again.");
      track("listing_analysis_failed");
    } finally {
      if (!user) { setChallenge(""); resetChallenge(n => n + 1); }
      setBusy("");
    }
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
      <ThemeToggle className="ld-theme" />
      {loading ? <AccountPlaceholder /> : user ? <a className="ld-primary" href="/dashboard">Dashboard</a> : <div><a href="/login">Log in</a><a className="ld-primary" href="/signup" onClick={signup}>Create free account</a></div>}
    </header>
    <main>
      {outOfCredits && <AiCreditsDialog onDismiss={() => setOutOfCredits(false)} />}
      <div className="ld-hero">
        <div className="ld-mini"><DoctorCat ready={Boolean(form.title.trim() && form.description.trim() && split(form.tags).length)}/></div>
        <span className="ld-kicker">Listing Doctor · Free first check</span>
        <h1>Optimize Your POD Listings to <em>Reach More Buyers<svg viewBox="0 0 170 12" aria-hidden="true"><path d="M4 10Q69 -2 166 7" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/></svg></em></h1>
        <p>Check your Redbubble or TeePublic title, description and tags with AI. <strong>Try your first listing free, no signup required.</strong></p>
      </div>
      {user && !review && <nav className="dd-tabs" aria-label="Listing source">
        <button type="button" disabled={!!busy} aria-pressed={!picker} onClick={()=>setPicker(false)}>Enter manually</button>
        <button type="button" disabled={!!busy} aria-pressed={picker} onClick={()=>setPicker(true)}>My designs</button>
      </nav>}
      {picker ? <DesignPicker userId={user.id} onPick={d=>{
        const {design_id,...copy}=listingFor(d);
        setPicked(d); link(design_id); setForm(editable(copy)); setPicker(false); setError("");
      }}/> : <article ref={panel} tabIndex={-1} aria-busy={!!busy}>
        {review && <button className="ld-back" disabled={!!busy} onClick={() => { setReview(null); setError(""); history.replaceState(null, "", "/listing-doctor"); }}><ArrowLeft size={16}/> Edit original</button>}
        <div className={review ? "ld-columns ld-results" : "ld-columns"}>
          {review && <Feedback {...review}/>}
          <form onSubmit={run}>
            <fieldset disabled={!!busy || loading}>
              {linked && <div className="dd-linked">{picked?.id === linked && <DoctorThumbnail design={picked} userId={user.id}/>}Checking the saved artwork too
                <button type="button" onClick={()=>link(null)}>Unlink image</button></div>}
              {review ? <h2>Optimized listing</h2> : <>
                <div className="ld-form-head"><h2>Your listing</h2>
                  <button type="button" onClick={() => { link(null); setForm({...form, ...example}); setError(""); }}><WandSparkles size={15}/> Try an example</button>
                </div>
                <div className="ld-label" id="ld-market">Marketplace</div>
                <div className="ld-platforms" role="group" aria-labelledby="ld-market">{Object.entries(platforms).map(([key, label]) =>
                  <button type="button" key={key} disabled={!!linked && key!==form.marketplace} aria-pressed={form.marketplace === key} onClick={() => setForm({...form, marketplace:key})}>
                    <img src={`/brand/${key}-logo.svg`} alt="" width="24" height="24"/>{label}</button>)}</div>
              </>}
              <Fields key={review ? "optimized" : "original"} value={review ? draft : form} change={review ? setDraft : setForm} optimized={!!review}/>
              {!loading && !user && <GuestChallenge key={challengeId} onToken={setChallenge}/>}
              <div className="ld-actions"><button className="ld-primary" type="submit" disabled={!user && !challenge}>{busy ? <LoaderCircle className="ld-spin" size={18}/> : <Sparkles size={18}/>}{review ? "Analyze optimized listing" : "Analyze Listing"}</button>
                {!review && <button type="button" onClick={() => { link(null); setForm(empty); setError(""); }}><RotateCcw size={15}/> Clear form</button>}
              </div>
              <small>{loading ? "\u00a0" : user ? "Checks save to your history, use one AI credit and require marketplace access." : "Your first analysis is free. No account needed. Daily limits apply."}</small>
              {review && user && <p><button type="button" disabled={saved} onClick={save}>{saved ? "Saved to history" : "Save original AI report"}</button> · <a href="/dashboard/doctor">History</a></p>}
            </fieldset>
            {busy && <p role="status" className="ld-busy">{busy}</p>}
            {error && <p role="alert">{error} <a href={user ? "/pricing" : "/login"}>{user ? "View plans" : "Log in"}</a></p>}
            {review && !user && <div className="ld-cta"><h3>Save your analysis and optimize more listings with PodPilot.</h3>
              <a className="ld-primary" href="/signup" onClick={signup}>Create free account</a>
              <p>Open Listing Doctor in your dashboard sidebar in this tab within an hour to save this report. Further account checks need marketplace access and AI credits.</p></div>}
            {review && <p><a href={"/" + review.listing.marketplace + "/import"}>Import your designs</a> and automate uploads with an eligible <a href="/pricing">plan</a>.</p>}
          </form>
          {!review && <Preview form={form} busy={busy}/>}
        </div>
      </article>}
      <section id="how"><Heart size={20} aria-hidden="true"/><h2>How Listing Doctor works</h2>
        <p>Paste your listing, review six quality scores, then copy the edits that fit your design.</p>
        <div><section><h3>Check your first listing for free</h3>Enter your title, description and tags. No account needed. See which words describe the artwork, which repeat and what a shopper might still want to know.</section>
        <section><h3>Review a collection</h3>Sign in and choose My designs to compare saved artwork with its listing. Check several designs together, then apply edits in the editor. Each check uses one AI credit and requires marketplace access.</section></div>
      </section>
      <section className="ld-guide" aria-labelledby="ld-example">
        <h2 id="ld-example">How to improve print-on-demand listing SEO</h2>
        <p>A shopper who searches for “orange cat coffee art” has a specific picture in mind. Naming those details helps the right person discover your work. A clear description and an accurate preview can then help them decide whether to buy. If visits rise without sales, check how the design looks on the product before rewriting more tags.</p>
        <p>Imagine a drawing of a sleepy orange cat curled around a coffee mug. A title like “Funny Cat Gift” leaves out the detail that might make a coffee lover stop scrolling.</p>
        <div className="ld-example">
          <h3>Try a more specific listing</h3>
          <dl>
            <dt>Title</dt><dd>Sleepy Orange Cat Hugging a Coffee Mug</dd>
            <dt>Description</dt><dd>An orange tabby wraps both paws around a warm mug. A little morning humor for cat people who need coffee before conversation.</dd>
            <dt>Tags</dt><dd>orange tabby, sleepy cat, coffee lover, morning humor, cat illustration</dd>
          </dl>
        </div>
        <h3>Redbubble tags and keywords</h3>
        <p>Start with the subject, then add details like the action and art style. For this design, “orange tabby” tells shoppers more than repeating “cat” in every tag. <a href="https://help.redbubble.com/hc/en-us/articles/360047166432-How-do-I-tag-my-designs">Redbubble allows up to 15 tags</a> of up to 50 characters each. Use only the ones that fit.</p>
        <h3>Choosing a TeePublic main tag</h3>
        <p>What would someone type to find this exact illustration? Try “sleepy cat” as the main tag, then add supporting tags such as “coffee lover”. Put your main tag first when using the checker. <a href="https://www.teepublic.com/blog/tagging-101">See TeePublic’s tagging guide</a>.</p>
        <h3>What should you work on next?</h3>
        <ul>
          <li>Need more visits? Try these guides to <a href="/blog/how-to-get-more-sales-on-redbubble">reaching Redbubble buyers</a> and <a href="/blog/how-to-get-more-sales-on-teepublic">promoting a TeePublic storefront</a>.</li>
          <li>Getting views but no orders? Check <a href="/blog/why-redbubble-designs-arent-selling">why your Redbubble designs aren’t selling</a>.</li>
          <li>Preparing a collection? Learn <a href="/blog/redbubble-tags-guide">how to choose Redbubble tags</a> or use the <a href="/blog/pod-listing-optimization">print-on-demand listing checklist</a>.</li>
        </ul>
        <details><summary>What does my listing score mean?</summary>
          <p>The score averages six checks for title, description, tags, keyword coverage, repetition and completeness. It measures listing quality. It cannot predict search position or guarantee sales.</p></details>
        <details><summary>Does the AI see my artwork?</summary>
          <p>Manual checks review text only. Choose a saved PodPilot design to include the image. Review the suggestions before saving, especially wording and visual details.</p></details>
      </section>
    </main>
  </div>;
}
