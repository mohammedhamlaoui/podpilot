import httpx

from app.services import pinterest_trends as pinterest
from app.services import trend_store as store
from scripts import update_discovery


def test_pinterest_cache(monkeypatch, tmp_path):
    monkeypatch.setenv("POD_TRENDS_DB", str(tmp_path / "test.sqlite"))
    monkeypatch.delenv("PINTEREST_TRENDS_TOKEN", raising=False)
    assert pinterest.cached()["state"] == "disabled"
    monkeypatch.setenv("PINTEREST_TRENDS_TOKEN", "test-token")
    store.initialize()
    for task in ("archive", "dictionary", "metadata"):
        assert store.claim(task)
    calls = []

    def get(url, headers, timeout):
        assert headers["Authorization"] == "Bearer test-token"
        assert url == pinterest.URL and timeout == 15
        calls.append(url)
        rows = [{"keyword": "cats"}, {"keyword": "Cats"}] if len(calls) == 1 else []
        return httpx.Response(200, json={"trends": rows}, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", get)
    assert update_discovery.main() == 0
    assert pinterest.cached()["items"] == ["cats"]
    assert update_discovery.main() == 0 and len(calls) == 1
    with store.connection(True) as db:
        db.execute("update sources set period=null, attempted=null where source='pinterest'")
    assert update_discovery.main() == 1
    assert pinterest.cached()["state"] == "stale"
    assert pinterest.cached()["items"] == ["cats"]
