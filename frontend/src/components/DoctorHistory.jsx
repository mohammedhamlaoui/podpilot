import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, Plus, Stethoscope, Trash2 } from "lucide-react";
import api from "../api/client";
import { pendingReview } from "../lib/doctorEvents";
import "../doctor-history.css";

const endpoint = "/api/listing-doctor/history";
const labels = {
  title: "Title", description: "Description", tags: "Tags",
  keywords: "Keywords", repetition: "Low repetition", completeness: "Completeness",
};

function HistoryThumbnail({ row }) {
  const [image, setImage] = useState("");
  useEffect(() => {
    if (!row.design_id) return;
    const controller = new AbortController();
    let url;
    api.get("/api/designs/" + encodeURIComponent(row.design_id) + "/thumbnail", {
      responseType: "blob", signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted || !data?.size) return;
      url = URL.createObjectURL(data);
      setImage(url);
    }).catch(() => { /* Deleted or unavailable designs keep the marketplace logo. */ });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [row.design_id]);

  return <img src={image || "/brand/" + row.marketplace + "-logo.svg"}
    className={image ? "dh-artwork" : undefined} width="36" height="36" alt=""
    onError={image ? () => setImage("") : undefined}/>;
}

function ReportDetails({ id }) {
  const [detail, setDetail] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    api.get(endpoint + "/" + id, { signal: controller.signal })
      .then(({ data }) => setDetail(data))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, attempt]);

  if (failed) return <p role="alert">Could not load this report. <button onClick={() => retry(n => n + 1)}>Retry</button></p>;
  if (!detail) return <p role="status">Opening report…</p>;
  const { scores, recommendations, positives, problems, optimized } = detail.analysis_result;
  return <div className="dh-details">
    <h3>Quality breakdown</h3>
    <div className="dh-scores">
      {Object.entries(labels).map(([key, label]) => <div key={key}>
        <strong>{scores[key]}/100</strong>{label}
        <progress aria-label={label} value={scores[key]} max="100"/>
      </div>)}
    </div>
    <div className="dh-notes">
      {[["What works", positives], ["Issues", problems], ["Suggested edits", recommendations]].map(([label, notes]) =>
        <section key={label}><h3>{label}</h3>
          {notes.length ? <ul>{notes.map((note, i) => <li key={i}>{note}</li>)}</ul> : <p>No issues flagged.</p>}
        </section>)}
    </div>
    <div className="dh-versions">
      {[
        ["Original", detail.original_title, detail.original_description, detail.original_tags],
        ["AI suggestion", optimized.title, optimized.description, optimized.tags],
      ].map(([label, title, description, tags]) => <section key={label}>
        <h3>{label}</h3><strong>{title}</strong><p>{description}</p>
        <div>{tags.map((tag, i) => <span key={i}>{tag}</span>)}</div>
      </section>)}
    </div>
    <a href={"/listing-doctor?id=" + id}>Edit, copy or recheck <ArrowUpRight size={16}/></a>
  </div>;
}

export default function DoctorHistory({ summary }) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({});
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [expanded, expand] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setError("");
    setRows(null);
    setError("");
    api.get(endpoint, { params: { offset, ...filters } })
      .then(({data}) => {
        if (!active) return;
        setRows(data);
        expand(data[0]?.id ?? null);
      })
      .catch(() => { if (active) setError("Could not load history."); });
    return () => { active = false; };
  }, [offset, revision, filters]);

  async function remove(id) {
    if (!window.confirm("Delete this saved analysis?")) return;
    setDeleting(true);
    try {
      await api.delete(endpoint + "/" + id);
      if (rows.length === 1 && offset) setOffset(offset - 10);
      else refresh(n => n + 1);
    } catch { setError("Could not delete this analysis."); }
    finally { setDeleting(false); }
  }

  return <section className="doctor-history">
    <div className="dh-head">
      <div><h1>Listing Doctor</h1><p>Review saved analyses and reuse your best edits.</p></div>
      <a href="/listing-doctor"><Plus size={18}/> Check a listing</a>
    </div>
    <div className="dh-credit">
      <Stethoscope size={22}/>
      <div><strong>AI credits</strong>
        <p>One credit per analysis or recheck. Opening saved reports is free.</p>
      </div>
      {summary?.has_subscription && summary.daily_ai_tokens_remaining != null ?
        <div><strong>{summary.daily_ai_tokens_remaining} / {summary.daily_ai_tokens_limit} daily credits left</strong>
          <p>{Number(summary.ai_tokens || 0).toLocaleString()} extra · Daily reset at 00:00 UTC</p></div>
        : <a href="/pricing">View plans</a>}
    </div>
    {pendingReview() && <a className="dh-pending" href="/listing-doctor?resume=1">Review and save your free analysis →</a>}
    <h2>Saved analyses</h2>
    <form className="dh-search" onSubmit={event => {
      event.preventDefault();
      setOffset(0);
      setFilters({ ...filters, q: query.trim() });
    }}>
      <input type="search" aria-label="Search saved titles" placeholder="Search saved titles" maxLength={180}
        value={query} onChange={event => setQuery(event.target.value)}/>
      <select aria-label="Filter by marketplace" value={filters.marketplace || ""} onChange={event => {
        setOffset(0);
        setFilters({ q: query.trim(), marketplace: event.target.value || undefined });
      }}>
        <option value="">All marketplaces</option>
        <option value="redbubble">Redbubble</option>
        <option value="teepublic">TeePublic</option>
      </select>
      <button>Search</button>
    </form>
    {error ? <p role="alert">{error} <button onClick={() => refresh(n => n + 1)}>Retry</button></p>
      : !rows ? <p role="status">Loading saved analyses…</p>
      : !rows.length && <p>{offset ? "End of history." : filters.q || filters.marketplace ? "No matching reports." : "Your signed-in analyses will appear here automatically."}</p>}
    {rows?.map(row => {
      const open = expanded === row.id;
      const name = row.marketplace === "redbubble" ? "Redbubble" : "TeePublic";
      return <article key={row.id}>
        <div className="dh-row">
          <button className="dh-toggle" aria-expanded={open} onClick={() => expand(open ? null : row.id)}>
            <HistoryThumbnail row={row}/>
            <span><strong>{row.original_title}</strong><small>{name} · {new Date(row.created_at).toLocaleString(undefined, {dateStyle:"medium", timeStyle:"short"})}</small></span>
            <b>{row.overall_score}<small>/100</small></b><ChevronDown size={18}/>
          </button>
          <button className="dh-delete" title="Delete report" aria-label={"Delete report for " + row.original_title} disabled={deleting} onClick={() => remove(row.id)}><Trash2 size={17}/></button>
        </div>
        {open && <ReportDetails id={row.id}/>}
      </article>;
    })}
    <footer>{offset > 0 && <button disabled={deleting} onClick={() => setOffset(offset - 10)}>Previous</button>}
      {rows?.length === 10 && <button disabled={deleting} onClick={() => setOffset(offset + 10)}>Next</button>}</footer>
  </section>;
}
