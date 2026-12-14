import { useEffect, useRef, useState } from "react";
import { ExternalLink, ShieldAlert, X } from "lucide-react";
import { buildUSPTOUrl } from "./TrademarkModal";
import "./trademark-review.css";

const tones = ["live", "review", "dead"];
const captions = ["Live match", "Check status", "Dead record"];
const reasons = [
  "This term matched a live USPTO record. Review the mark and its goods and services before publishing.",
  "The status of this match is unclear. Check the latest record at the USPTO.",
  "This record is marked dead. Other records or rights may still apply.",
];

function rank(record) {
  const status = String(record.status || "").toLowerCase();
  return status.includes("live") ? 0 : status.includes("dead") ? 2 : 1;
}

function groupsFor(matches) {
  const groups = new Map();
  for (const record of matches) {
    const term = String(record.matched_term || record.term || record.trademark || "").trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (!groups.has(key)) groups.set(key, { key, term, records: [] });
    groups.get(key).records.push(record);
  }
  for (const group of groups.values()) {
    group.records.sort((a, b) => rank(a) - rank(b));
    group.tone = rank(group.records[0]);
  }
  return [...groups.values()].sort((a, b) => a.tone - b.tone || b.term.length - a.term.length);
}

function Evidence({ group, close }) {
  const [index, setIndex] = useState(0);
  const { records } = group;
  const record = records[index];
  const tone = rank(record);
  const url = buildUSPTOUrl(record.serial);
  const detail = useRef(null);
  useEffect(() => { detail.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  return (
    <div ref={detail} className="tmr-detail" data-tone={tones[tone]} role="region" aria-label="Match details">
      <div className="tmr-row">
        <strong>{record.trademark || group.term}</strong>
        <button type="button" aria-label="Close match details" onClick={close}><X size={17} /></button>
      </div>
      <b>{record.status || "Status unavailable"}{record.registered ? " · Registered" : ""}
        {record.classification && " · Class " + record.classification}</b>
      <p>{reasons[tone]}</p>
      <div className="tmr-row">
        {records.length > 1 ? (
          <select aria-label="USPTO record" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {records.map((item, i) => <option key={i} value={i}>{i + 1} of {records.length} · {item.status || "Unknown"} · {item.serial || "No serial"}</option>)}
          </select>
        ) : <span>{record.serial && "Serial " + record.serial}</span>}
        {url ? <a href={url} target="_blank" rel="noopener noreferrer">Open in USPTO <ExternalLink size={14} /></a> : <span>USPTO link unavailable</span>}
      </div>
    </div>
  );
}

function CheckedListing({ result }) {
  const [selected, select] = useState("");
  const focus = useRef(null);
  const groups = groupsFor(result.matches);
  const active = groups.find((g) => g.key === selected);
  const seen = new Set();
  const data = result.listing;
  const fields = [["Title", data.title], ["Description", data.description], ["Main tag", data.primary_tag || data.main_tag], ["Tags", data.supporting_tags]];
  function word(group, text, key) {
    seen.add(group.key);
    return <button type="button" key={key} className="tmr-word" data-tone={tones[group.tone]}
      aria-pressed={selected === group.key} aria-label={text + " · " + captions[group.tone]}
      onClick={(event) => {
        focus.current = event.currentTarget;
        select(selected === group.key ? "" : group.key);
      }}>{text}</button>;
  }
  function highlight(raw) {
    const text = Array.isArray(raw) ? raw.join(", ") : String(raw || "");
    const spans = [];
    for (const group of groups) {
      const escaped = group.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const pattern = new RegExp("(?<![\\p{L}\\p{N}])" + escaped + "(?![\\p{L}\\p{N}])", "giu");
      for (const hit of text.matchAll(pattern)) {
        const start = hit.index;
        const end = start + hit[0].length;
        if (spans.some((s) => start < s.end && end > s.start)) continue;
        spans.push({ start, end, group });
      }
    }
    if (!spans.length) return null;
    let pos = 0;
    const nodes = [];
    for (const { start, end, group } of spans.sort((a,b) => a.start - b.start)) {
      nodes.push(text.slice(pos, start), word(group, text.slice(start, end), start));
      pos = end;
    }
    return [...nodes, text.slice(pos)];
  }
  const lines = fields.map(([label, value]) => {
    const content = highlight(value);
    return content && <div key={label} className="tmr-line"><small>{label}</small>{content}</div>;
  });
  const extra = groups.filter((g) => !seen.has(g.key));
  return <>
    <div className="tmr-guide">{tones.map((tone, i) => groups.some((g) => g.tone === i) &&
      <span key={tone} data-tone={tone}>{captions[i]}</span>)}</div>
    <p>Click a highlighted term to review the checked text.</p>
    {lines}
    {!!extra.length && <div className="tmr-line"><small>Other matches</small>{extra.map((g) => word(g, g.term, g.key))}</div>}
    {active && <Evidence key={active.key} group={active} close={() => {select(""); focus.current?.focus();}} />}
    <small>Last check only. Check again after edits. Matches do not establish infringement.</small>
  </>;
}

export default function TrademarkReview({ results, designId, openReport }) {
  const matches = results.filter((r) => r.listing && r.matches?.length);
  const current = matches.find((r) => r.designId === designId);
  const [dismissed, dismiss] = useState(null);
  const [chosen, choose] = useState(null);
  const panel = useRef(null);
  useEffect(() => {
    choose(null);
    if (panel.current) panel.current.scrollIntoView?.({ block: "nearest" });
  }, [results, designId]);
  const hidden = dismissed === results;
  if (!matches.length || (!current && results.length === 1)) return null;
  const result = matches.includes(chosen) ? chosen : current || matches[0];
  return <>
    {hidden && (
      <button type="button" className="tmr-show" autoFocus aria-label="Show results for trademark check"
        onClick={() => {
          dismiss(null);
          requestAnimationFrame(() => panel.current?.focus());
        }}>
        <ShieldAlert size={16} aria-hidden="true" /> Show results
      </button>
    )}
    <section ref={panel} hidden={hidden} tabIndex={-1} className="tmr" aria-label="Trademark review">
      <div className="tmr-row">
        <strong><ShieldAlert size={18} /> Trademark check</strong>
        <button type="button" style={{ marginLeft: "auto" }} onClick={openReport}>Full report ({results.reduce((n,r) => n + (r.matches?.length || 0), 0)})</button>
        <button type="button" className="tmr-dismiss" aria-label="Hide trademark check" title="Hide trademark check" onClick={() => dismiss(results)}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {results.length > 1 && <select aria-label="Checked listing with matches" value={matches.indexOf(result)}
        onChange={(e) => choose(matches[Number(e.target.value)])}>
        {matches.map((r,i) => <option key={i} value={i}>{i+1}. {r.designLabel || "Untitled design"}</option>)}
      </select>}
      {results.some((r) => r.failed_terms?.length || r.errors?.length) && <p role="alert">Some checks failed. See the full report.</p>}
      <CheckedListing key={results.indexOf(result)} result={result} />
    </section>
  </>;
}
