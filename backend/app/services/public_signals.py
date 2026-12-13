"""Public daily US article readership and observed holiday dates."""
from datetime import date, timedelta
from urllib.parse import quote

from app.services.pod_trends import clean, relevance, FeedError

WIKI = "https://wikimedia.org/api/rest_v1/metrics/pageviews/top-per-country/US/all-access/"
HOLIDAYS = "https://date.nager.at/api/v3/PublicHolidays/"
HEADERS = {"User-Agent": "PodPilot/1.0 (https://podpilot.space/contact)"}


def wiki_url(day):
    return WIKI + day.strftime("%Y/%m/%d")


def wiki_entries(body, day):
    report, = body["items"]
    if (report["country"] != "US" or report["access"] != "all-access" or
            date(*(int(report[k]) for k in ("year", "month", "day"))) != day):
        raise FeedError("Unexpected Wikimedia dataset")
    entries = {}
    for article in report["articles"]:
        title = clean(article.get("article"), 200)
        views = article.get("views_ceil")
        if (article.get("project") != "en.wikipedia" or not title or ":" in title
                or title == "Main_Page" or type(views) is not int or not 0 < views < 2**31):
            continue
        term = title.replace("_", " ")
        key = term.casefold()
        category, keyword = relevance(key)
        entries.setdefault(key, dict(term=term, term_key=key, category=category, keyword=keyword,
            views_ceil=views, article_url="https://en.wikipedia.org/wiki/" + quote(title, safe=""), news=[]))
        if len(entries) >= 1000:
            break
    if not entries:
        raise FeedError("No usable US articles")
    return list(entries.values())


def json_response(response):
    response.raise_for_status()
    if len(response.content) > 2_000_000:
        raise FeedError("Oversized public dataset")
    return response.json()


def fetch_wiki(client, today, previous):
    for age in (1, 2, 3):
        day = today - timedelta(days=age)
        if previous and day <= date.fromisoformat(previous):
            return None
        response = client.get(wiki_url(day), headers=HEADERS, timeout=15)
        if response.status_code == 404:
            continue
        return day, wiki_entries(json_response(response), day)
    raise FeedError("No recent US readership report")


def fetch_events(client, today):
    events = {}
    for year in (today.year, today.year + 1):
        url = f"{HOLIDAYS}{year}/US"
        rows = json_response(client.get(url, headers=HEADERS, timeout=15))
        if not isinstance(rows, list) or not rows:
            raise FeedError("No holiday calendar")
        accepted = 0
        for row in rows:
            name = clean(row.get("localName"), 150)
            day = date.fromisoformat(row["date"])
            if (not name or row["countryCode"] != "US" or day.year != year or
                    row["global"] is not True or "Public" not in row["types"]):
                continue
            accepted += 1
            if today <= day <= today + timedelta(days=366):
                events[(day, name)] = dict(term=name, date=day.isoformat(), source_url=url)
        if not accepted:
            raise FeedError("No nationwide public holidays")
    if not events:
        raise FeedError("No upcoming dates")
    return today, [events[key] for key in sorted(events)]


NASA = "https://ssd-api.jpl.nasa.gov/cad.api"


def fetch_space(client, today):
    """JPL close approaches are predictions in TDB, not local visibility or hazard alerts."""
    from datetime import datetime
    end = today + timedelta(days=90)
    params = {"date-min":today.isoformat(), "date-max":end.isoformat(), "dist-max":"5LD", "sort":"date"}
    response = client.get(NASA, params=params, headers=HEADERS, timeout=20)
    body = json_response(response)
    if body["signature"].get("version") != "1.5" or body["signature"].get("source") != "NASA/JPL SBDB Close Approach Data API":
        raise FeedError("Unexpected JPL report")
    if body.get("count") == 0:
        return today, []
    rows = body["data"]
    if len(rows) != int(body["count"]):
        raise FeedError("Incomplete JPL data")
    events = []
    for row in rows:
        event = dict(zip(body["fields"],row,strict=True))
        name = clean(event["des"],80)
        when = datetime.strptime(event["cd"],"%Y-%b-%d %H:%M")
        if name and today <= when.date() <= end and 0 < float(event["dist"]) < 0.014:
            events.append(dict(date=when.date().isoformat(),term="Earth flyby · "+name,
                               time_tdb=event["cd"],distance_au=event["dist"],source_url=str(response.url)))
    if not events:
        raise FeedError("Invalid JPL records")
    return today, events
