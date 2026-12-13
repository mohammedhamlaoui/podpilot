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
