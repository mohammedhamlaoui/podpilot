"""Parse the fixed public US feed. Never follow links supplied in the XML."""
import re
import time
import unicodedata
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

import httpx

SOURCE = "Google Trending Searches"
URL = "https://trends.google.com/trending/rss?geo=US"
HT = "{https://trends.google.com/trending/rss}"
RULES = {
    "Seasonal": r"holidays?|christmas|halloween|thanksgiving|valentine['’]?s?|easter|new year['’]?s?|hanukkah|diwali|lunar new year|4th of july|independence day|mother['’]?s day|father['’]?s day|graduation|solstice",
    "Animals": r"animals?|dogs?|cats?|puppies|kittens?|horses?|frogs?|pets?|otters?|capybaras?|penguins?|pandas?",
    "Hobbies": r"camping|hiking|fishing|knitting|gardening|quilting|crochet|birdwatching|photography",
    "Sports": r"soccer|football|pickleball|basketball|golf|baseball|tennis|marathon|hockey|running club|volleyball",
    "Gaming": r"gaming|gamers?|video games?|esports",
    "Occupations": r"nurses?|teachers?|doctors?|engineers?|firefighters?",
    "Humor": r"funny|humor|sarcastic|jokes?|memes?",
    "Art styles": r"retro|vintage|watercolor|minimalist|pixel art|floral|abstract",
    "Lifestyle": r"moms?|dads?|yoga|coffee|fitness|vegan|stargazing|meteor shower|northern lights",
    "Fashion": r"shirts?|tshirts?|tees?|hoodies?|sweatshirts?|apparel|streetwear|sneakers?",
}
EXCLUDE = re.compile(r"\b(death|dead|died|dies|killed|shooting|murder|attack|crash|arrested|recall|disaster|missing|tragedy|injury|scores?|schedule|odds|tickets|standings|vs|weather|forecast|results?|news|near me)\b")


class FeedError(Exception):
    pass


def relevance(key):
    if not EXCLUDE.search(key):
        for name, pattern in RULES.items():
            match = re.search(r"\b(?:" + pattern + r")\b", key)
            if match:
                return name, match.group()
    return None, None


def clean(value, limit):
    text = " ".join((value or "").split())
    if not text or len(text) > limit or any(unicodedata.category(c) in ("Cc", "Cf") for c in text):
        return None
    return text


def references(item):
    seen = set()
    for ref in item.findall(HT + "news_item"):
        title = clean(ref.findtext(HT + "news_item_title"), 512)
        url = clean(ref.findtext(HT + "news_item_url"), 2048)
        if not title or not url or url in seen or re.search(r"[\s\\]", url):
            continue
        try:
            link = urlsplit(url)
            if link.scheme not in ("http", "https") or not link.hostname or link.username is not None:
                continue
        except ValueError:
            continue
        seen.add(url)
        yield dict(title=title, url=url, publisher=clean(ref.findtext(HT + "news_item_source"), 160))
        if len(seen) >= 10:
            break


def parse(raw, now):
    if len(raw) > 2_000_000 or b"\0" in raw or b"<!DOCTYPE" in raw.upper():
        raise FeedError("Unsafe RSS document")
    try:
        channel = ET.fromstring(raw.decode("utf-8-sig")).find("channel")
    except (UnicodeError, ET.ParseError) as exc:
        raise FeedError("Invalid RSS") from exc
    if channel is None or channel.findtext("link", "").strip() != URL:
        raise FeedError("Unexpected country or source")
    rows = {}
    for item in channel.findall("item"):
        term = clean(item.findtext("title"), 200)
        if not term:
            continue
        try:
            published = parsedate_to_datetime(item.findtext("pubDate", ""))
            if not published.tzinfo or not now - timedelta(days=7) <= published <= now + timedelta(minutes=10):
                continue
        except (ValueError, TypeError, OverflowError):
            continue
        traffic = clean(item.findtext(HT + "approx_traffic"), 32)
        if traffic and not re.fullmatch(r"\d+(?:[,.]\d+)*\s*[KMB]?\+?", traffic, re.I):
            traffic = None
        key = unicodedata.normalize("NFKC", term).casefold()
        category, keyword = relevance(key)
        stamp = published.astimezone(timezone.utc).isoformat()
        if key not in rows or stamp > rows[key]["published_at"]:
            rows[key] = dict(term=term, term_key=key, published_at=stamp, traffic=traffic,
                             category=category, keyword=keyword, news=list(references(item)))
    if not rows or len(rows) > 500:
        raise FeedError("No valid daily feed or unexpected feed size")
    return list(rows.values())


def fetch(client):
    for attempt in range(3):
        delay = 2 ** attempt
        try:
            with client.stream("GET", URL, timeout=15, headers={"Accept": "application/rss+xml, application/xml"}) as response:
                if response.status_code == 200:
                    raw = bytearray()
                    for chunk in response.iter_bytes(65536):
                        raw.extend(chunk)
                        if len(raw) > 2_000_000:
                            raise FeedError("RSS too large")
                    return parse(bytes(raw), datetime.now(timezone.utc))
                if response.status_code != 429 and response.status_code < 500:
                    raise FeedError("RSS unavailable")
                retry = response.headers.get("Retry-After")
                if retry:
                    if not retry.isdigit() or len(retry) > 2 or int(retry) > 60:
                        raise FeedError("Retry deferred")
                    delay = max(delay, int(retry))
        except httpx.TransportError:
            pass
        if attempt < 2:
            time.sleep(delay)
    raise FeedError("RSS retries exhausted")
