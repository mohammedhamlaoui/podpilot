"""Run after npm run build. Requires BeautifulSoup and Playwright Chromium."""
import json
import xml.etree.ElementTree as ET
from pathlib import Path
import re

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "dist"
base = "https://podpilot.space"
guides = ["/blog/how-to-get-more-sales-on-redbubble","/blog/how-to-get-more-sales-on-teepublic","/blog/why-redbubble-designs-arent-selling","/blog/redbubble-tags-guide","/blog/pod-listing-optimization"]
checker = "/listing-doctor"
cta = "Optimize your Redbubble or TeePublic listing free with PodPilot."
paths = [node.text.removeprefix(base) for node in ET.parse(root / "sitemap.xml").iterfind(".//{*}loc")]
assert set(guides + [checker]) <= set(paths)
# Match the wildcard group using the path anchors and literal question marks used on this site.
rules = (root / "robots.txt").read_text().split("User-agent: *", 1)[1].split("User-agent:", 1)[0]
excluded = [line.split(":", 1)[1].strip() for line in rules.splitlines() if line.startswith("Disallow:")]


def blocked(path):
    for rule in excluded:
        pattern = re.escape(rule.removesuffix("$")).replace(r"\*", ".*")
        if re.match(pattern + ("$" if rule.endswith("$") else ""), path):
            return True
    return False


assert blocked("/dashboard") and blocked("/admin/users")
titles, descriptions = set(), set()


def file_for(path):
    return root / ((path.strip("/") or "index") + ".html")


# Keep historical URLs working without routing readers through redirects.
redirects = {}
for line in (root / "_redirects").read_text().splitlines():
    parts = line.split()
    if len(parts) == 3 and parts[0].startswith("/") and parts[2] == "301":
        redirects[parts[0]] = parts[1]
assert redirects.items() >= {
    "/redbubble-upload-automation": "/blog/redbubble-upload-automation",
    "/teepublic-upload-automation": "/blog/teepublic-upload-automation",
    "/blog/ai-listing-generator-for-print-on-demand": "/ai-listing-generator",
}.items()
assert not set(paths).intersection(redirects)
assert set(redirects.values()) <= set(paths)
for path in paths:
    soup = BeautifulSoup(file_for(path).read_text(encoding="utf-8"), "html.parser")
    for anchor in soup.select("a[href]"):
        target = anchor["href"].removeprefix(base).split("?")[0].split("#")[0]
        assert target not in redirects, (path, target, redirects.get(target))
    assert not blocked(path), path
    assert len(soup.select("title")) == len(soup.select("h1")) == len(soup.select("link[rel=canonical]")) == 1, path
    assert len(soup.select("meta[name=description]")) == 1, path
    assert soup.select_one("link[rel=canonical]")["href"] == base + path, path
    assert not soup.select('meta[name=robots][content*=noindex]'), path
    title = soup.title.text.strip()
    description = soup.select_one("meta[name=description]")["content"].strip()
    assert title and title not in titles and description and description not in descriptions, path
    titles.add(title)
    descriptions.add(description)
    if path in guides + [checker]:
        assert soup.select_one('meta[property="og:title"]')["content"] == title
        assert soup.select_one('meta[property="og:url"]')["content"] == base + path
        graph = json.loads(soup.select_one("#seo-jsonld-dynamic").string)["@graph"]
        types = {node["@type"] for node in graph}
        if path == checker:
            assert title == "Redbubble & TeePublic SEO Tool to Reach More Buyers | PodPilot"
            assert description == "Improve your Redbubble and TeePublic listings with AI. Optimize titles, descriptions and tags to help relevant shoppers discover your designs. Try PodPilot free."
            assert soup.h1.get_text(strip=False) == "Optimize Your POD Listings to Reach More Buyers"
            assert "WebApplication" in types
            assert all(soup.select_one(f'main a[href="{url}"]') for url in guides)
        else:
            assert {"Article", "BreadcrumbList"} <= types
            anchors = soup.select('article a[href="/listing-doctor"]')
            assert len(anchors) >= 2 and any(a.get_text(strip=True) == cta for a in anchors), path
            for link in soup.select('article a[href^="/"]'):
                assert link["href"] in paths, link["href"]

print("Verified metadata, canonical, indexing and links across", len(paths), "URLs")
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True)
    def serve(route):
        url = route.request.url
        if not url.startswith(base + "/"):
            return route.abort()
        path = url[len(base):].split("?")[0]
        target = file_for(path) if path in paths else root / path.lstrip("/")
        if not target.is_file() or root not in target.resolve().parents:
            return route.abort()
        route.fulfill(path=target)
    page.route("**/*", serve)
    for path in [checker] + guides:
        page.goto(base + path)
        page.wait_for_load_state("networkidle")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), path
        assert page.locator("h1").count() == 1
        assert page.locator("#seo-jsonld-dynamic").count() == 1
        if path == checker:
            assert page.locator("#original-title").bounding_box()["y"] < 812
        else:
            assert page.get_by_role("link", name=cta, exact=True).count() == 1
        print(path, "local DOM ready ms", page.evaluate("Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)"))
    browser.close()
