import os
from datetime import datetime, timezone, timedelta
from email.utils import format_datetime
from types import SimpleNamespace
from unittest.mock import Mock, patch

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("R2_ENDPOINT", "https://example.r2.cloudflarestorage.com")
for key in ("SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
            "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
    os.environ.setdefault(key, "test-" + key.lower())

from app.api import pod_trends as api
from app.services import pod_trends as p
from scripts.refresh_pod_trends import refresh
from app.services import trend_store as store
from app.services.public_signals import wiki_entries

now = datetime.now(timezone.utc)


def feed(*terms):
    items = "".join(f"""
        <item><title>{term}</title><ht:approx_traffic>2,000+</ht:approx_traffic>
        <pubDate>{format_datetime(now)}</pubDate>
        <ht:news_item><ht:news_item_title>Report</ht:news_item_title>
        <ht:news_item_url>https://example.org/news</ht:news_item_url>
        <ht:news_item_source>Publisher</ht:news_item_source></ht:news_item>
        </item>""" for term in terms)
    return f'<rss xmlns:ht="{p.HT[1:-1]}"><channel><link>{p.URL}</link>{items}</channel></rss>'.encode()


def test_source_fields_and_deduplication():
    rows = p.parse(feed("Cat   Day", "cat day", "Stock index"), now)
    assert len(rows) == 2
    assert rows[0]["term"] == "Cat Day" and rows[0]["category"] == "Animals"
    assert rows[0]["traffic"] == "2,000+" and rows[0]["published_at"] == now.replace(microsecond=0).isoformat()
    assert rows[0]["news"] == [dict(title="Report", publisher="Publisher", url="https://example.org/news")]
    assert rows[1]["category"] is None


def test_bad_optional_fields():
    raw = feed("cat").replace(b"2,000+", b"n/a").replace(b"https://example.org/news", b"javascript:alert(1)")
    row, = p.parse(raw, now)
    assert row["traffic"] is None and not row["news"]


@pytest.mark.parametrize("raw", [b"", b"<!DOCTYPE rss>"+feed("cat"), feed(),
                                 feed("cat").replace(b"geo=US", b"geo=CA"),
                                 feed("cat").replace(format_datetime(now).encode(), b"broken")])
def test_reject_invalid_feed(raw):
    with pytest.raises(p.FeedError):
        p.parse(raw, now)


@pytest.mark.parametrize("term,category", [("football scores", None), ("christmas", "Seasonal"),
                                            ("dog attack", None), ("catalog", None),
                                            ("crochet", "Hobbies"), ("gaming", "Gaming")])
def test_relevance(term, category):
    assert p.relevance(term)[0] == category


@pytest.fixture(autouse=True)
def cache(tmp_path,monkeypatch):
    monkeypatch.setenv("POD_TRENDS_DB", str(tmp_path/"local.db"))
    store.initialize()


def test_public_feed_and_hourly_cache():
    def handle(req):
        assert str(req.url) == p.URL and req.method == "GET" and "authorization" not in req.headers
        return httpx.Response(200, content=feed("stock index"))
    transport = Mock(side_effect=handle)
    with httpx.Client(transport=httpx.MockTransport(transport)) as client:
        assert refresh(client) == refresh(client) == 0
    assert transport.call_count == 1
    assert api.read(0)["matches"] == 0 and api.read(0)["total"] == 1


@pytest.mark.parametrize("failure", [httpx.ReadTimeout("timeout"), httpx.Response(429), httpx.Response(503)])
def test_retry_retains_previous_data(failure):
    db = Mock()
    transport = Mock(side_effect=[failure]*3)
    with httpx.Client(transport=httpx.MockTransport(transport)) as client, patch.object(p.time, "sleep") as sleep:
        assert refresh(client) == 1
        assert [c.args[0] for c in sleep.call_args_list] == [1,2]
    assert api.read(0)["state"] == "error"


def test_access_and_cached_history():
    app = FastAPI()
    app.include_router(api.router)
    client = TestClient(app)
    assert client.get("/api/trends").status_code == 401
    app.dependency_overrides[api.get_current_user] = lambda: SimpleNamespace(id="free")
    assert client.get("/api/trends?country=CA").status_code == 422
    assert client.get("/api/trends?days=8").status_code == 422
    assert client.post("/api/trends/refresh").status_code in (404,405)
    with patch.object(api, "enforce_user_limit", side_effect=HTTPException(429)):
        assert client.get("/api/trends/categories").status_code == 429
    with patch.object(store,"utcnow",return_value=now-timedelta(hours=3)):
        assert store.claim("google")
        store.save("google",now.date(),p.parse(feed("cat"),now))
        assert not store.claim("google")
    assert client.get("/api/trends").json()["stale"]
    assert store.claim("google")
    store.save("google",now.date(),p.parse(feed("cat","other","hiking"),now))
    data = client.get("/api/trends").json()
    assert data["total"]==3 and data["matches"]==2
    assert [i["status"] for i in data["items"]]==["Recurring","New"]
    assert len(client.get("/api/trends/"+data["items"][0]["id"]).json()["history"])==2
    assert len(client.get("/api/trends?pod=false").json()["items"])==3
    assert client.get("/api/trends/12345678-aaaa-4444-aaaa-123456789012").status_code==404


def test_separate_daily_sources():
    report = dict(country="US",access="all-access",year=now.year,month=now.month,day=now.day,
                  articles=[dict(article="Cat",project="en.wikipedia",views_ceil=700)])
    rows=wiki_entries({"items":[report]},now.date())
    assert store.claim("wiki")
    store.save("wiki",now.date(),rows)
    assert api.read(0,source="wiki")["items"][0]["views_ceil"]==700
    assert not api.read(0)["items"]
    assert store.claim("calendar")
    store.save("calendar",now.date(),[dict(date=now.date().isoformat(),term="Day")])
    assert len(api.events()["items"])==1
    assert not store.claim("calendar")


def test_rollback():
    store.claim("google")
    row=p.parse(feed("cat"),now)[0]
    with pytest.raises(Exception):
        store.save("google",now.date(),[row,row])
    assert api.read(0)["total"]==0


def test_niche_evidence():
    from app.services.niche_rules import extract
    assert extract("World Chess Championship 2026",{}, {})["niche"]=="Chess"
    assert extract("Army Black Knights football",{}, {})["niche"]=="Football"
    assert extract("Michael J. Fox",{"description":"Canadian-American actor"},{}) is None
    assert extract("Boston Marathon bombing",{}, {}) is None
    assert extract("HTTP cookie",{}, {}) is None
    assert extract("Santa Claus",{}, {})["niche"]=="Christmas"
    assert extract("Nancy Grace Roman Space Telescope",{}, {})["niche"]=="Astronomy"
    assert extract("Cane Corso",{},{"cane corso":("Animals","Dog enthusiasts","Dog breeds originating in Italy")})["matched_field"]=="Wikipedia category"
    assert extract("Article",{"qid":"Q12","description":"American chess player"}, {})["matched_field"]=="Wikidata"
    assert extract("Unknown",{"categories":["American football teams"]}, {}) is None
    assert extract("Unknown",{"categories":["Space telescopes"]}, {})["niche"]=="Astronomy"


def test_archive_is_idempotent_and_sorted_by_report_date():
    store.claim("wiki")
    day=now.date()
    row=dict(term="Cat",term_key="cat",category="Animals",keyword="cat",views_ceil=900,news=[])
    store.save("wiki",day,[row])
    earlier=day-timedelta(days=4)
    past=dict(row,views_ceil=400)
    stamp=(now+timedelta(days=1)).isoformat()
    assert store.import_wiki_day(earlier,stamp,[past])==1
    assert store.import_wiki_day(earlier,stamp,[past])==0
    data=api.read(90,source="wiki")
    assert data["coverage"]==2 and len(data["missing_days"])==88
    item=data["items"][0]
    assert item["first_seen"]==earlier.isoformat() and item["views_ceil"]==900
    assert api.read(0,source="wiki")["items"][0]["views_ceil"]==900
    assert [r["views_ceil"] for r in api.detail(item["id"],90,"wiki")["history"]]==[900,400]


def test_niche_grouping():
    store.claim("google")
    store.save("google",now.date(),p.parse(feed("Chess","World Chess Championship 2026","Other"),now))
    data=api.read(0,pod=True)
    assert (data["total"],data["matches"],data["niches"])==(3,2,1)
    assert len(data["items"])==1 and data["items"][0]["topic_count"]==2


def test_jpl_source():
    from app.services.public_signals import fetch_space
    body=dict(signature=dict(version="1.5",source="NASA/JPL SBDB Close Approach Data API"),
              count=1,fields=["cd","des","dist"],data=[[now.strftime("%Y-%b-%d %H:%M"),"Test","0.005"]])
    with httpx.Client(transport=httpx.MockTransport(lambda req:httpx.Response(200,json=body))) as client:
        day,rows=fetch_space(client,now.date())
        assert day==now.date() and rows[0]["source_url"].startswith("https://ssd-api.jpl.nasa.gov/")
        store.claim("nasa")
        store.save("nasa",day,rows)
        assert api.events("nasa")["items"][0]["distance_au"]=="0.005"
        body["signature"]["version"]="unknown"
        with pytest.raises(p.FeedError):
            fetch_space(client,day)
