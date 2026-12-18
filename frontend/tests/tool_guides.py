from pathlib import Path
import json
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "dist"
base = "https://podpilot.space"
links = ["/compare/" + f.stem for f in (root / "compare").glob("*.html") if f.stem.count("-vs-") < 2]
assert len(links) == 6
hub = "/compare/best-print-on-demand-automation-tools"
assert hub in (root / "index.html").read_text(encoding="utf-8")


def target(path):
    return root / ((path.strip("/") or "index") + ".html")


def serve(route):
    url = route.request.url.split("?")[0]
    if url.startswith(base + "/"):
        path = url[len(base):]
        file = target(path) if path in ["/", *links] else root / path.lstrip("/")
        if file.is_file() and root in file.resolve().parents:
            return route.fulfill(path=file)
    route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page()
    page.route("**/*", serve)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    for path in links:
        doc = BeautifulSoup(target(path).read_bytes(), "html.parser")
        assert doc.select_one("link[rel=canonical]")["href"] == base + path
        assert [a["href"] for a in doc.select(".tool-guide dl a")] == ["/pricing"]
        assert not doc.select('.tool-guide a[href^="http"], .tool-guide a[href^="//"]')
        graph = json.loads(doc.select_one("#seo-jsonld-dynamic").string)["@graph"]
        assert graph[0]["itemListElement"][-1]["item"] == base + path
        assert {a["href"] for a in doc.select(".guide-links a")} == set(links) - {path}
        assert doc.select_one('.guide-actions a[href="/pricing"]')
        page.goto(base + path, wait_until="networkidle")
        assert page.url == base + path and page.title() == doc.title.text
        assert page.locator("h1").inner_text() == doc.h1.text
        assert "noindex" not in page.locator('meta[name=robots]').get_attribute("content")
        for width, theme in [(360, "light"), (1366, "dark")]:
            page.set_viewport_size({"width":width, "height":820})
            page.evaluate("theme => document.documentElement.dataset.theme = theme", theme)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), path
        assert not errors, errors
        print("Verified", path)
    browser.close()
