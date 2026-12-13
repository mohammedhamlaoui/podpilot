import { useEffect, useRef, useState } from "react";
import { Activity, ArrowUpRight, ExternalLink, Search, X } from "lucide-react";
import api from "../api/client";
import "./pod-trends.css";

const time = (value) =>
  new Date(value).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }) + " UTC";

function Summary({ item }) {
  return (
    <>
      <div className="pt-row">
        <small>
          {item.category} · {item.country}
        </small>
        <span className="pt-status" data-status={item.status}>
          {item.status}
        </span>
      </div>
      <h2>{item.term}</h2>
      <p>
        Approx. traffic <strong>{item.traffic || "Not reported"}</strong>
      </p>
      <small>
        {item.source_name}
        <br />
        Published {time(item.published_at)}
        <br />
        Observed {time(item.fetched_at)}
      </small>
      <p>
        Seen on {item.appearances} {item.appearances === 1 ? "day" : "days"} ·
        First seen {item.first_seen}
      </p>
    </>
  );
}

function Detail({ item, close }) {
  const modal = useRef(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const el = modal.current;
    el.showModal();
    const controller = new AbortController();
    api
      .get("/api/trends/" + item.id, {
        params: { days: 90 },
        signal: controller.signal,
      })
      .then(({ data }) => setHistory(data.history))
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      el.close();
    };
  }, [item.id]);
  return (
    <dialog ref={modal} aria-label="Search evidence" onCancel={close}>
      <div className="pt-row">
        <b>Search evidence</b>
        <button aria-label="Close" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <Summary item={item} />
      <p>
        “{item.keyword}” matched the {item.category.toLowerCase()} keyword
        rules. Check rights and relevance before designing.
      </p>
      <p>
        New means first seen in our snapshots. Recurring means seen on multiple
        days, which can include a single ongoing story. Daily snapshots can miss
        short-lived searches.
      </p>
      <a href={item.source_url} target="_blank" rel="noopener noreferrer">
        US Google Trends RSS <ExternalLink size={14} />
      </a>
      <h3>Daily sightings · 90 days</h3>
      {!history && !error && <p role="status">Loading history…</p>}
      {error && (
        <p role="alert">Full history unavailable. Showing cached evidence.</p>
      )}
      {(history || item.history).map((row, index) => (
        <details key={row.snapshot_day} open={index === 0}>
          <summary>
            {row.snapshot_day} · {row.traffic || "Traffic unavailable"}
          </summary>
          <small>
            Published {time(row.published_at)}
            <br />
            Observed {time(row.fetched_at)}
          </small>
          {row.news.length ? (
            <ul>
              {row.news.map((ref) => (
                <li key={ref.url}>
                  <a href={ref.url} target="_blank" rel="noopener noreferrer">
                    {ref.title}
                  </a>{" "}
                  {ref.publisher}
                </li>
              ))}
            </ul>
          ) : (
            <p>No news references supplied.</p>
          )}
        </details>
      ))}
      <div className="pt-actions">
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(item.term);
              setCopied(true);
            } catch {
              window.prompt("Copy search term", item.term);
            }
          }}
        >
          {copied ? "Copied" : "Copy search term"}
        </button>
        <a
          href="/listing-doctor?from=trends"
          onClick={() => {
            try {
              sessionStorage.setItem(
                "pod-trend-listing",
                JSON.stringify({
                  marketplace: "redbubble",
                  title: item.term,
                  description: "",
                  tags: item.term,
                }),
              );
            } catch {}
          }}
        >
          Open Listing Doctor
        </a>
      </div>
    </dialog>
  );
}

export default function PodTrends() {
  const [filters, setFilters] = useState({
    country: "US",
    days: "1",
    category: "",
    source: "google",
  });
  const [categories, setCategories] = useState([]);
  const [data, setData] = useState(null);
  const [selected, select] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setData(null);
    Promise.all([
      api.get("/api/trends", { params: filters, signal }),
      api.get("/api/trends/categories", { signal }),
    ])
      .then(([response, list]) => {
        if (!signal.aborted) {
          setData(response.data);
          setCategories(list.data);
        }
      })
      .catch(() => {
        if (!signal.aborted) setData({ state: "offline", items: [] });
      });
    return () => controller.abort();
  }, [filters]);
  const filter = (label, key, options) => (
    <label>
      {label}
      <select
        value={filters[key]}
        onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
      >
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="pod-trends">
      <h1>PodPilot POD Trends</h1>
      <p>
        <strong>Google Trending Searches · United States</strong>
        <br />
        These searches match POD keywords. They do not verify POD market demand,
        sales or competition. Google reports approximate traffic buckets, not
        exact search volumes.
      </p>
      <div className="pt-filters">
        {filter("Country", "country", [["US", "United States"]])}
        {filter("Time range", "days", [
          [1, "Latest snapshot"],
          ...[7, 30, 90].map((d) => [d, d + " days"]),
        ])}
        {filter("Category", "category", [
          ["", "All categories"],
          ...categories.map((c) => [c, c]),
        ])}
        {filter("Data source", "source", [
          ["google", "Google Trending Searches"],
        ])}
      </div>
      {!data ? (
        <p role="status">Loading daily snapshots…</p>
      ) : data.state === "offline" ? (
        <p role="alert">
          Trend cache unavailable.{" "}
          <button onClick={() => setFilters({ ...filters })}>Retry</button>
        </p>
      ) : (
        <>
          {data.state === "error" && (
            <p role="alert">
              The RSS refresh failed.{" "}
              {data.last_success
                ? "Showing the last successful snapshot."
                : "No snapshot is available yet."}
            </p>
          )}
          {data.stale && (
            <p role="alert">
              Stale data · Last successful refresh {time(data.last_success)}
            </p>
          )}
          <div className="pt-row pt-summary">
            <b>
              <Activity size={17} /> {data.items.length} shown ·{" "}
              {data.items.filter((i) => i.status === "Recurring").length}{" "}
              recurring
            </b>
            <small>
              {data.last_success
                ? "Last refresh " + time(data.last_success)
                : "No successful refresh"}
            </small>
          </div>
          {data.items.length ? (
            <>
              <p>
                New and recurring refer to days observed in PodPilot’s daily
                snapshots.{" "}
                {filters.days !== "1" &&
                  "History includes past searches that may no longer be trending."}
              </p>
              <div className="pt-grid">
                {data.items.map((item) => (
                  <article key={item.id}>
                    <Summary item={item} />
                    <button className="pt-primary" onClick={() => select(item)}>
                      View details <ArrowUpRight size={16} />
                    </button>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <section className="pt-empty">
              <Search size={30} />
              <h2>
                {data.last_success
                  ? "No POD matches"
                  : "Waiting for the first snapshot"}
              </h2>
              <p>
                {data.last_success
                  ? "No searches matched the selected POD filters in this period. Try a longer time range or another category."
                  : "Results appear after the daily RSS import."}
              </p>
            </section>
          )}
        </>
      )}
      {selected && <Detail item={selected} close={() => select(null)} />}
    </div>
  );
}
