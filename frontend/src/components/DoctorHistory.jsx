import { useEffect, useState } from "react";
import api from "../api/client";
import { pendingReview } from "../lib/doctorEvents";

export default function DoctorHistory() {
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setRows(null);
    setError("");
    api.get("/api/listing-doctor/history", { params: { offset } })
      .then(({data}) => { if (active) setRows(data); })
      .catch(() => { if (active) setError("Could not load history."); });
    return () => { active = false; };
  }, [offset, revision]);

  async function remove(id) {
    if (!window.confirm("Delete this saved analysis?")) return;
    try {
      await api.delete("/api/listing-doctor/history/" + id);
      if (rows.length === 1 && offset) setOffset(offset - 10);
      else refresh(n => n + 1);
    } catch { setError("Could not delete this analysis."); }
  }

  return <section className="pp-dash-section doctor-history">
    <div><h2>Listing Doctor</h2><a href="/listing-doctor">Check a listing →</a></div>
    {pendingReview() && <a href="/listing-doctor?resume=1">Review and save your free analysis</a>}
    {error ? <p role="alert">{error} <button onClick={() => refresh(n => n + 1)}>Retry</button></p>
      : !rows ? <p role="status">Loading saved analyses…</p>
      : !rows.length && <p>{offset ? "End of history." : "Your saved analyses will appear here."}</p>}
    {rows?.map(row => <div key={row.id}>
      <a href={"/listing-doctor?id=" + row.id}>{row.original_title}</a>
      <span>{row.marketplace} · {new Date(row.created_at).toLocaleDateString()} · {row.overall_score}/100</span>
      <button onClick={() => remove(row.id)}>Delete</button>
    </div>)}
    <div>{offset > 0 && <button onClick={() => setOffset(offset - 10)}>Previous</button>}
    {rows?.length === 10 && <button onClick={() => setOffset(offset + 10)}>Next</button>}</div>
  </section>;
}
