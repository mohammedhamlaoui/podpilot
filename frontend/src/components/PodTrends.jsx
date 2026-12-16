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
  nasa: "NASA / JPL",
};
const metric = (row) =>
  row.views_ceil
    ? row.views_ceil.toLocaleString("en-US") + " approx. views"
    : row.traffic
      ? row.traffic + " approx. traffic"
      : "Traffic unavailable";

function HistoryChart({ history, end }) {
  if (!history?.length || !end || !history[0].views_ceil) return null;
  const peak = Math.max(...history.map((r) => r.views_ceil));
  const byDay = new Map(
    history.map((row) => [row.snapshot_day, row.views_ceil]),
  );
  const days = Array.from({ length: 90 }, (_, i) =>
    new Date(Date.parse(end) - (89 - i) * 86400000).toISOString().slice(0, 10),
  );
  return (
    <figure className="pt-chart">
      <figcaption>US Wikipedia · {history.length} days listed in 90</figcaption>
      <div
        role="img"
        aria-label="Daily approximate article views. Blank days mean no observation."
      >
        {days.map((day) => (
          <span
            key={day}
            title={
              day +
              " · " +
              (byDay.get(day)?.toLocaleString("en-US") ?? "Not observed")
            }
            style={{
              height: byDay.has(day)
                ? Math.max(3, (byDay.get(day) / peak) * 100) + "%"
                : "0%",
            }}
          />
        ))}
      </div>
      <footer>
        <span>{date(days[0])}</span>
        <span>{date(end)}</span>
      </footer>
      <small>
        Blank days have no observation. Bar heights use this article’s own peak.
      </small>
    </figure>
  );
}

function Summary({ item }) {
  return (
    <>
      <div className="pt-row">
        <small>{item.category || "General"} · US</small>
        <span className="pt-status" data-status={item.status}>
          {item.status}
        </span>
      </div>
      <h2>{item.topic_count ? item.niche : item.term}</h2>
      {item.topic_count ? (
        <div className="pt-evidence">
          <small>
            Source topic · {item.topic_count}{" "}
            {item.topic_count === 1 ? "match" : "matches"} in this theme
          </small>
          <br />
          <b>{item.term}</b>
        </div>
      ) : item.niche ? (
        <div className="pt-evidence">Related theme · {item.niche}</div>
      ) : null}
      {item.related?.length > 0 && (
        <div className="pt-keywords">
          {item.related.slice(0, 4).map((word) => (
            <span key={word}>{word}</span>
          ))}
        </div>
      )}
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
        First seen {date(item.first_seen)} · Last seen {date(item.snapshot_day)}
      </p>
    </>
  );
}

function KeywordSearch({ words }) {
  const options = [...new Set(words.filter(Boolean))];
  const [word, choose] = useState(options[0]);
  const query = encodeURIComponent(word);
  return (
    <div className="pt-research">
      <label>
        Research keyword
        <select value={word} onChange={(e) => choose(e.target.value)}>
          {options.map((term) => <option key={term}>{term}</option>)}
        </select>
      </label>
      <div className="pt-actions">
        <a target="_blank" rel="noopener noreferrer" href={`https://www.pinterest.com/search/pins/?q=${query}`}>
          Search Pinterest <ExternalLink size={14} />
        </a>
        <a target="_blank" rel="noopener noreferrer" href={`https://www.tiktok.com/search?q=${query}`}>
          Search TikTok <ExternalLink size={14} />
        </a>
      </div>
      <small>External searches open in a new tab. They do not confirm popularity on either platform.</small>
    </div>
  );
}

function PinterestKeywords() {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    api.get("/api/trends/pinterest")
      .then(({ data }) => { if (active) setResult(data); })
      .catch(() => { if (active) setResult({ state: "error" }); });
    return () => { active = false; };
  }, []);
  if (!result || result.state === "disabled") return null;
  return (
    <section className="pt-source">
      <h2>Pinterest · US growing keywords</h2>
      {result.preview && <small>Owner preview only</small>}
      <p>Search growth over the last quarter · Separate from dashboard filters and POD matches.</p>
      {result.state === "error" && <p role="status">Pinterest keywords unavailable.</p>}
      {result.state === "pending" && <p>Waiting for the first Pinterest report.</p>}
      {result.state === "stale" && <p role="alert">Showing an older Pinterest report.</p>}
      {result.items?.length > 0 && <>
        <a href="https://trends.pinterest.com/" target="_blank" rel="noopener noreferrer">Pinterest Trends</a> · Updated {time(result.updated)}
        <p>{result.items.join(" · ")}</p>
        <KeywordSearch words={result.items} />
      </>}
    </section>
  );
}

function Detail({ item, close }) {
  const modal = useRef(null);
  const [history, setHistory] = useState(null);
  const [end, setEnd] = useState(null);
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
      .then(({ data }) => {
        setHistory(data.history);
        setEnd(data.period_end);
      })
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
      {item.keyword ? (
        <>
          <p>
            <b>{item.niche}</b> is an inferred theme. The metric belongs to the
            original topic only.
          </p>
          <p>
            <strong>{item.matched_field || "Title"}</strong> ·{" "}
            {item.matched_text || item.keyword}
          </p>
          {item.matched_field === "Wikipedia category" && (
            <p>
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={
                  "https://en.wikipedia.org/wiki/Category:" +
                  encodeURIComponent(item.matched_text.replaceAll(" ", "_"))
                }
              >
                View Wikipedia category
              </a>
            </p>
          )}
          {item.qid && (
            <p>
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={"https://www.wikidata.org/wiki/" + item.qid}
              >
                Wikidata · {item.qid}
              </a>{" "}
              {item.description}{" "}
              {item.metadata_date && (
                <small>
                  {" "}
                  · Retrieved {date(item.metadata_date.slice(0, 10))}
                </small>
              )}
            </p>
          )}
          {item.related?.length > 0 && (
            <p>Related keywords · {item.related.join(", ")}</p>
          )}
        </>
      ) : (
        <p>No theme identified in available evidence.</p>
      )}
      <KeywordSearch words={[item.niche, item.term, ...(item.related || [])]} />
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
      <HistoryChart history={history} end={end} />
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
              await navigator.clipboard.writeText(item.niche || item.term);
              setCopied(true);
            } catch {
              window.prompt("Copy topic", item.niche || item.term);
            }
          }}
        >
          {copied ? "Copied" : item.niche ? "Copy theme" : "Copy topic"}
        </button>
        <a
          href="/listing-doctor?from=trends"
          onClick={() => {
            try {
              sessionStorage.setItem(
                "pod-trend-listing",
                JSON.stringify({
                  marketplace: "redbubble",
                  title: item.niche || item.term,
                  description: "",
                  tags: item.niche || item.term,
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

function Calendar({ items, source }) {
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
            <strong>
              {event.term}
              {event.time_tdb && (
                <small>
                  <br />
                  {event.time_tdb} TDB ·{" "}
                  {Number(event.distance_au).toPrecision(4)} AU
                </small>
              )}
            </strong>
            <span>
              {days === 0
                ? "Today"
                : days === 1
                  ? "Tomorrow"
                  : days + " days away"}
            </span>
            {source !== "calendar" && (
              <a
                href={event.source_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {names[source]} <ExternalLink size={13} />
              </a>
            )}
          </article>
        );
      })}
    </div>
  );
}

function Results({ source, filters, select }) {
  const [theme, setTheme] = useState("");
  const panel = useRef(null);
  const jump = (page, next = theme) => {
    setTheme(next);
    setOffset(page);
    panel.current?.scrollIntoView({ block: "start" });
  };
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const events = source === "calendar" || source === "nasa";
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    api
      .get(events ? "/api/trends/events" : "/api/trends", {
        params: events
          ? { source }
          : {
              ...filters,
              source,
              offset,
              ...(theme ? { theme, pod: false } : {}),
            },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setData(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData({ state: "offline" });
      });
    return () => controller.abort();
  }, [source, events, filters, offset, retry, theme]);
  if (!data) return <p role="status">Loading {names[source]}…</p>;
  if (data.state === "offline")
    return (
      <p role="alert">
        {names[source]} cache unavailable.{" "}
        <button onClick={() => setRetry(retry + 1)}>Retry</button>
      </p>
    );
  const grouped = filters.pod && !theme;
  const total = grouped ? (data.niches ?? data.matches) : data.total;
  return (
    <section className="pt-source" ref={panel}>
      {theme && (
        <div className="pt-row">
          <strong>Source topics · {theme}</strong>
          <button onClick={() => jump(0, "")}>Back to themes</button>
        </div>
      )}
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
            {source === "nasa"
              ? "Astronomy calendar · Predicted near-Earth flybys within five lunar distances over the next 90 days. Times use JPL’s TDB scale. These are global events, with no visibility or hazard assessment."
              : "Nationwide US public holidays · Observed dates may differ from celebration dates. Calendar entries are planning reminders only."}
          </p>
          {data.items.length ? (
            <Calendar items={data.items} source={source} />
          ) : (
            <p>No upcoming dates available.</p>
          )}
        </>
      ) : (
        <>
          <p>
            {source === "google"
              ? "Hourly US search snapshots · Google supplies approximate traffic buckets."
              : "Daily US readership of English Wikipedia articles · Latest report " +
                (data.snapshot_day
                  ? date(data.snapshot_day)
                  : "the latest available day") +
                ". Reports can lag."}
          </p>
          {source === "wiki" && data.coverage !== undefined && (
            <p className="pt-coverage">
              {data.coverage}/90 daily reports available.{" "}
              {data.missing_days?.length > 0 && (
                <>
                  No report for{" "}
                  {data.missing_days.slice(0, 4).map(date).join(", ")}
                  {data.missing_days.length > 4 ? " and more dates" : ""}.
                </>
              )}
            </p>
          )}
          {data.last_success && (
            <dl className="pt-stats">
              {[
                [
                  source === "google" ? "Unique searches" : "Unique articles",
                  data.total,
                ],
                [
                  grouped ? "Distinct themes" : "POD matches",
                  grouped ? (data.niches ?? data.matches) : data.matches,
                ],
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
                    {item.topic_count > 1 && (
                      <button
                        className="pt-related"
                        onClick={() => jump(0, item.niche)}
                      >
                        See all {item.topic_count} source topics
                      </button>
                    )}
                    <button className="pt-primary" onClick={() => select(item)}>
                      View details <ArrowUpRight size={16} />
                    </button>
                  </article>
                ))}
              </div>
              {total > 24 && (
                <div className="pt-row">
                  <button disabled={!offset} onClick={() => jump(offset - 24)}>
                    Previous
                  </button>
                  <small>
                    {offset + 1}–{offset + data.items.length} of {total}
                  </small>
                  <button
                    disabled={offset + 24 >= total}
                    onClick={() => jump(offset + 24)}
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
      ? ["calendar", "nasa"]
      : filters.source === "all"
        ? ["google", "wiki"]
        : [filters.source];
  return (
    <div className="pod-trends">
      <h1>PodPilot POD Trends</h1>
      <p>
        Explore US searches, Wikipedia readership, holidays and astronomy
        events. These signals do not verify POD demand, sales or competition.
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
                days: id === "pod" ? "90" : "0",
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
              ? "Each inferred theme shows one source topic. Views and search traffic measure that topic only. Check trademarks and artwork rights. "
              : ""}
            Counts cover all topics in each filtered source. Recurring means
            seen in multiple snapshots.{" "}
            {filters.days !== "0" && "History includes past topics."}
          </p>
        </>
      )}
      {tab === "now" && filters.source === "all" && <PinterestKeywords key={tick} />}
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
