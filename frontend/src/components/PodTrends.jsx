import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ExternalLink,
  Flame,
  ScanSearch,
  ShieldAlert,
  X,
} from "lucide-react";
import api from "../api/client";
import "./pod-trends.css";

const time = (value) =>
  new Date(value).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }) + " UTC";
const date = (value) =>
  new Date(value + "T00:00:00Z").toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
const tabs = [
  ["now", "Trending Now", Flame],
  ["pod", "POD Opportunities", ScanSearch],
  ["events", "Upcoming Events", CalendarDays],
];
const names = {
  google: "Google Trending Searches",
  wiki: "Wikimedia Pageviews",
  calendar: "Nager.Date",
};
const metric = (row) =>
  row.views_ceil
    ? row.views_ceil.toLocaleString("en-US") + " approx. views"
    : row.traffic
      ? row.traffic + " approx. traffic"
      : "Traffic unavailable";

function Summary({ item }) {
  return (
    <>
      <div className="pt-row">
        <small>{item.category || "General"} · US</small>
        <span className="pt-status" data-status={item.status}>
          {item.status}
        </span>
      </div>
      <h2>{item.term}</h2>
      <p>
        <strong>{metric(item)}</strong>
      </p>
      <small>
        {item.source_name}
        <br />
        {item.published_at
          ? "Published " + time(item.published_at)
          : "Report for " + date(item.snapshot_day)}
        <br />
        Collected {time(item.fetched_at)}
      </small>
      <p>
        {item.appearances} {item.appearances === 1 ? "snapshot" : "snapshots"} ·
        First seen {date(item.first_seen)}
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
        params: { days: 90, source: item.source },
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
  }, [item.id, item.source]);
  return (
    <dialog ref={modal} aria-label="Source evidence" onCancel={close}>
      <div className="pt-row">
        <b>Source evidence</b>
        <button aria-label="Close" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <Summary item={item} />
      <p>
        {item.keyword ? (
          <>
            <b>“{item.keyword}”</b> matched our {item.category.toLowerCase()}{" "}
            rules. This is a theme for research.
          </>
        ) : (
          "No POD category matched this title."
        )}
      </p>
      <div className="pt-rights">
        <ShieldAlert size={18} /> No rights check performed. Review trademarks,
        names, team logos and copyrighted artwork before selling.{" "}
        <a
          href="https://www.uspto.gov/trademarks/search"
          target="_blank"
          rel="noopener noreferrer"
        >
          Search USPTO
        </a>
      </div>
      <p>
        New means one recorded appearance. Recurring means multiple snapshots,
        which may cover one ongoing story.
      </p>
      <a href={item.source_url} target="_blank" rel="noopener noreferrer">
        Original {item.source_name} report <ExternalLink size={14} />
      </a>
      <h3>Sightings · 90 days</h3>
      {!history && !error && <p role="status">Loading history…</p>}
      {error && (
        <p role="alert">Full history unavailable. Showing cached evidence.</p>
      )}
      {(history || item.history).map((row, index) => (
        <details key={row.fetched_at} open={index === 0}>
          <summary>
            {row.views_ceil ? date(row.snapshot_day) : time(row.fetched_at)} ·{" "}
            {metric(row)}
          </summary>
          {row.article_url ? (
            <a href={row.article_url} target="_blank" rel="noopener noreferrer">
              Read Wikipedia article
            </a>
          ) : (
            <>
              <small>Published {time(row.published_at)}</small>
              {row.news.length ? (
                <ul>
                  {row.news.map((ref) => (
                    <li key={ref.url}>
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {ref.title}
                      </a>{" "}
                      {ref.publisher}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No news references supplied.</p>
              )}
            </>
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
              window.prompt("Copy topic", item.term);
            }
          }}
        >
          {copied ? "Copied" : "Copy topic"}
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

function Calendar({ items }) {
  return (
    <div className="pt-calendar">
      {items.map((event) => {
        const days = Math.round(
          (Date.parse(event.date) -
            Date.parse(new Date().toISOString().slice(0, 10))) /
            86400000,
        );
        return (
          <article key={event.term + event.date}>
            <time dateTime={event.date}>{date(event.date)}</time>
            <strong>{event.term}</strong>
            <span>
              {days === 0
                ? "Today"
                : days === 1
                  ? "Tomorrow"
                  : days + " days away"}
            </span>
            <a
              href={event.source_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Nager.Date <ExternalLink size={13} />
            </a>
          </article>
        );
      })}
    </div>
  );
}

function Results({ source, filters, select }) {
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const events = source === "calendar";
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    api
      .get(events ? "/api/trends/events" : "/api/trends", {
        params: events ? {} : { ...filters, source, offset },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setData(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData({ state: "offline" });
      });
    return () => controller.abort();
  }, [source, events, filters, offset, retry]);
  if (!data) return <p role="status">Loading {names[source]}…</p>;
  if (data.state === "offline")
    return (
      <p role="alert">
        {names[source]} cache unavailable.{" "}
        <button onClick={() => setRetry(retry + 1)}>Retry</button>
      </p>
    );
  const total = filters.pod ? data.matches : data.total;
  return (
    <section className="pt-source">
      <div className="pt-row">
        <h2>{names[source]}</h2>
        <small>
          {data.last_success
            ? "Last refresh " + time(data.last_success)
            : "Waiting for the first import"}
        </small>
      </div>
      {data.state === "error" && (
        <p role="alert">Refresh failed. Showing available cached evidence.</p>
      )}
      {data.stale && (
        <p role="alert">
          Stale data · Last successful refresh {time(data.last_success)}
        </p>
      )}
      {events ? (
        <>
          <p>
            Nationwide US public holidays · Observed dates may differ from
            celebration dates. Calendar entries are planning reminders only.
          </p>
          {data.items.length ? (
            <Calendar items={data.items} />
          ) : (
            <p>No upcoming dates available.</p>
          )}
        </>
      ) : (
        <>
          <p>
            {source === "google"
              ? "Hourly US search snapshots · Google supplies approximate traffic buckets."
              : "Daily US readership of English Wikipedia articles · Approximate views for " +
                (data.snapshot_day
                  ? date(data.snapshot_day)
                  : "the latest available day") +
                ". Reports can lag."}
          </p>
          {data.last_success && (
            <dl className="pt-stats">
              {[
                [
                  source === "google" ? "Unique searches" : "Unique articles",
                  data.total,
                ],
                ["POD matches", data.matches],
                ["New topics", data.new_topics],
                ["Recurring", data.total - data.new_topics],
              ].map(([label, n]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{n.toLocaleString("en-US")}</dd>
                </div>
              ))}
            </dl>
          )}
          {data.items.length ? (
            <>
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
              {total > 24 && (
                <div className="pt-row">
                  <button
                    disabled={!offset}
                    onClick={() => setOffset(offset - 24)}
                  >
                    Previous
                  </button>
                  <small>
                    {offset + 1}–{offset + data.items.length} of {total}
                  </small>
                  <button
                    disabled={offset + 24 >= total}
                    onClick={() => setOffset(offset + 24)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="pt-empty">
              <b>{filters.pod ? "No POD matches" : "No matching topics"}</b> ·
              Try another time range or source.
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function PodTrends() {
  const [tab, setTab] = useState("now");
  const [filters, setFilters] = useState({
    country: "US",
    days: "0",
    category: "",
    source: "all",
    pod: false,
  });
  const [categories, setCategories] = useState([]);
  const [selected, select] = useState(null);
  const [tick, refresh] = useState(0);
  useEffect(() => {
    api
      .get("/api/trends/categories")
      .then(({ data }) => setCategories(data))
      .catch(() => {});
    const timer = setInterval(() => refresh((t) => t + 1), 3600000);
    return () => clearInterval(timer);
  }, []);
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
  const sources =
    tab === "events"
      ? ["calendar"]
      : filters.source === "all"
        ? ["google", "wiki"]
        : [filters.source];
  return (
    <div className="pod-trends">
      <h1>PodPilot POD Trends</h1>
      <p>
        Explore US searches, Wikipedia readership and upcoming holidays. These
        signals do not verify POD demand, sales or competition.
      </p>
      <div className="pt-tabs" role="group" aria-label="Trend views">
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id);
              setFilters({
                ...filters,
                category: "",
                source: "all",
                pod: id === "pod",
              });
            }}
          >
            <Icon size={18} />
            {label}
          </button>
        ))}
      </div>
      {tab !== "events" && (
        <>
          <div className="pt-filters">
            {filter("Country", "country", [["US", "United States"]])}
            {filter("Time range", "days", [
              [0, "Latest snapshot"],
              ...[1, 7, 30, 90].map((d) => [
                d,
                d === 1 ? "1 day" : d + " days",
              ]),
            ])}
            {filter("Category", "category", [
              ["", "All categories"],
              ...categories.map((c) => [c, c]),
            ])}
            {filter("Data source", "source", [
              ["all", "All sources"],
              ["google", names.google],
              ["wiki", names.wiki],
            ])}
          </div>
          <p>
            {tab === "pod"
              ? "Cards show keyword matches only. Check trademarks and artwork rights before designing. "
              : ""}
            Counts cover all topics in each filtered source. Recurring means
            seen in multiple snapshots.{" "}
            {filters.days !== "0" && "History includes past topics."}
          </p>
        </>
      )}
      {sources.map((source) => (
        <Results
          key={source + JSON.stringify(filters) + tick}
          source={source}
          filters={filters}
          select={select}
        />
      ))}
      {selected && <Detail item={selected} close={() => select(null)} />}
    </div>
  );
}
