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
    "Seasonal": r"holidays?|christmas|halloween|thanksgiving|valentine['’]?s?|easter|new year['’]?s?|hanukkah|diwali|lunar new year|4th of july|independence day|mother['’]?s day|father['’]?s day|graduation|solstice|mardi gras|thanksgiving day|black friday|memorial day|kwanzaa|st[.]? patrick.s day|ramadan|eid|winter solstice|lunar eclipse|solar eclipse",
    "Animals": r"animals?|dogs?|cats?|puppies|kittens?|horses?|frogs?|pets?|otters?|capybaras?|penguins?|pandas?|raccoons?|foxes|fox|owls?|bears?|turtles?|sharks?|butterflies|butterfly|dinosaurs?|bunnies|rabbits?|dolphins?|whales?|wolves|wolf|golden retriever|dachshund|husky|corgi",
    "Hobbies": r"camping|hiking|fishing|knitting|gardening|quilting|crochet|birdwatching|photography|skiing|snowboarding|surfing|kayaking|climbing|pottery|painting|sewing|baking|sourdough|chess|cycling|birding|beekeeping|woodworking|astronomy|bird watching",
    "Sports": r"soccer|football|pickleball|basketball|golf|baseball|tennis|marathon|hockey|running club|volleyball|rugby|cricket|boxing|wrestling|gymnastics|skateboarding|swimming|ice skating|lacrosse|futsal",
    "Gaming": r"gaming|gamers?|video games?|esports",
    "Occupations": r"nurses?|teachers?|doctors?|engineers?|firefighters?|paramedics?|librarians?|truck drivers?|farmers?|veterinarians?|mechanics?",
    "Humor": r"funny|humor|sarcastic|jokes?|memes?",
    "Art styles": r"retro|vintage|watercolor|minimalist|pixel art|floral|abstract",
    "Lifestyle": r"moms?|dads?|yoga|coffee|fitness|vegan|stargazing|meteor shower|northern lights|aurora borealis|national parks?|wildflowers?|road trip|mountains?|constellations?|zodiac|astrology|book club|plant lovers?",
    "Fashion": r"shirts?|tshirts?|tees?|hoodies?|sweatshirts?|apparel|streetwear|sneakers?",
}
EXCLUDE = re.compile(r"\b(bombing|deaths?|killing|war|shootings?|funeral|cancer|victims?|trials?|suicide|dead|died|dies|killed|shooting|murder|attack|crash|arrested|recall|disaster|missing|tragedy|injury|championship|playoffs?|league|roster|election|lottery|obituary|scores?|schedule|odds|tickets|standings|vs|weather|forecast|results?|news|near me)\b")


class FeedError(Exception):
    pass


# Only let generic titles through. Names, titles and team references remain
# visible in the unfiltered feed, never as inferred merchandise ideas.
MODIFIERS = re.compile(r"\b(day|days|world|national|international|united states|us|american|happy|merry|first|last|of|the|and|a|an|in|for|to|on|when|is|what|date|eve|week|month|year|festival|celebration|season|history|ideas?|gifts?|lovers?|fans?|cute|funny|fun|best|big|little|black|white|red|blue|pink|golden|baby|kids?|men|women|girls?|boys?|family|winter|spring|summer|fall|autumn|night|lights|crafts?|decorations?|ornaments?|decor|trees?|cookies?|recipes?|costumes?|patterns?|designs?|tips|beginners?|snow|retro|vintage|[0-9]{4})\b")


def relevance(key):
    if not EXCLUDE.search(key) and not re.search(r"[()\[\]:]|^list of |^the holiday$|^a christmas carol$", key):
        remainder = key
        for pattern in RULES.values():
            remainder = re.sub(r"\b(?:" + pattern + r")\b", " ", remainder)
        if re.search(r"\w", MODIFIERS.sub(" ", remainder)):
            return None, None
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
