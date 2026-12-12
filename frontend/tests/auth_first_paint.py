"""Run after the production build. Check the first paint before auth restores."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


def test_public_header_first_paint():
    dist = Path(__file__).resolve().parents[1] / "dist"
    handler = partial(SimpleHTTPRequestHandler, directory=str(dist))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}"
        browser = pw.chromium.launch()
        try:
            for path in ["/", "/pricing", "/listing-doctor"]:
                url = origin + (path + ".html" if path != "/" else path)
                label = "Log in" if path == "/listing-doctor" else "Login"
                page = browser.new_page(java_script_enabled=False)
                page.goto(url)
                header = page.locator("header").first
                expect(header.locator(".account-placeholder")).to_be_visible()
                expect(header.get_by_text(label, exact=True)).to_have_count(0)
                expect(header.locator('a[href="/signup"]')).to_have_count(0)
                page.close()

                page = browser.new_page()
                page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/") else route.abort())
                page.route(origin + path, lambda route: route.fulfill(path=dist / ((path.strip("/") or "index") + ".html")))
                page.goto(origin + path)
                header = page.locator("header").first
                expect(header.get_by_text(label, exact=True)).to_be_visible(timeout=10000)
                expect(header.locator(".account-placeholder")).to_have_count(0)
                if path in ("/", "/pricing"):
                    links = page.get_by_role("link", name="Get Started Now")
                    expect(links.first).to_be_visible()
                    for link in links.all():
                        expect(link).to_have_attribute("href", "/signup")
                    page.route(origin + "/signup", lambda route: route.fulfill(path=dist / "index.html"))
                    links.first.click()
                    expect(page).to_have_url(origin + "/signup")
                    expect(page.get_by_text("Create your workspace", exact=True).first).to_be_visible()
                page.close()
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    test_public_header_first_paint()
    print("Public headers stay neutral until the guest session resolves")
