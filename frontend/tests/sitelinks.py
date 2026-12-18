from pathlib import Path
import json
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "dist"
base = "https://podpilot.space"
links = ["/blog", "/pricing", "/redbubble-automation-tool", "/teepublic-automation-tool"]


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
    page = browser.new_page(viewport={"width": 375, "height": 812})
    page.route("**/*", serve)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    for path in ["/", *links]:
        static = BeautifulSoup(target(path).read_bytes(), "html.parser")
        page.goto(base + path, wait_until="networkidle")
        assert not errors, errors
        for doc in [static, BeautifulSoup(page.content(), "html.parser")]:
            assert doc.title.text == static.title.text, path
            assert doc.select_one("link[rel=canonical]")["href"] == base + path, path
            assert len(doc.select("h1")) == 1, path
            graph = json.loads(doc.select_one("#seo-jsonld-dynamic").string)["@graph"]
            types = {node["@type"] for node in graph}
            if path == "/":
                assert {"WebSite", "Organization"} <= types
                assert all(doc.select_one(f'a[href="{link}"]') for link in links)
            else:
                assert "BreadcrumbList" in types, path
        print("Verified", path)
    browser.close()
