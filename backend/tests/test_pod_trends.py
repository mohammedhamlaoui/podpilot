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


def test_public_feed_and_daily_cache():
    db = Mock()
    db.rpc.return_value.execute.side_effect = [SimpleNamespace(data=v) for v in (True, 1, False)]
    def handle(req):
        assert str(req.url) == p.URL and req.method == "GET" and "authorization" not in req.headers
        return httpx.Response(200, content=feed("stock index"))
    transport = Mock(side_effect=handle)
    with httpx.Client(transport=httpx.MockTransport(transport)) as client:
        assert refresh(db, client) == refresh(db, client) == 0
    assert transport.call_count == 1
    assert db.rpc.call_args_list[1].args[1]["entries"][0]["category"] is None


@pytest.mark.parametrize("failure", [httpx.ReadTimeout("timeout"), httpx.Response(429), httpx.Response(503)])
def test_retry_retains_previous_data(failure):
    db = Mock()
    transport = Mock(side_effect=[failure]*3)
    with httpx.Client(transport=httpx.MockTransport(transport)) as client, patch.object(p.time, "sleep") as sleep:
        assert refresh(db, client) == 1
        assert [c.args[0] for c in sleep.call_args_list] == [1,2]
    db.rpc.assert_called_once_with("claim_pod_refresh", {})
    db.table().update.assert_called_once_with({"failed": True})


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
    with patch.object(api, "admin_client") as db:
        db().rpc().execute.return_value.data = dict(country="US",source_url=p.URL,
            last_success=(now-timedelta(days=2)).isoformat(),failed=True,
            items=[dict(appearances=n,history=[dict(term="cat")]) for n in (1,2)])
        data = client.get("/api/trends").json()
        assert data["stale"] and data["state"] == "error"
        assert [item["status"] for item in data["items"]] == ["New","Recurring"]
        assert client.get("/api/trends/sources").json()[0]["source_url"] == p.URL
        db().rpc().execute.return_value.data = dict(country="US",source_url=p.URL,
            last_success=now.isoformat(),failed=False,items=[])
        assert client.get("/api/trends/12345678-aaaa-4444-aaaa-123456789012").status_code == 404
