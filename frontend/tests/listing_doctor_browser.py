"""Run after npm run build with Python Playwright and Chromium installed."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/listing-doctor":
            self.path += ".html"
        super().do_GET()


dist = Path(__file__).resolve().parents[1] / "dist"
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(dist)))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/listing-doctor"
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width in [1366, 375]:
        page = browser.new_page(viewport={"width": width, "height": 900})
        page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url.split("/listing")[0]) else route.abort())
        # Browser checks use a synthetic widget. Never send its response to a real API.
        page.add_init_script("""window.turnstile = {
          render(el, opts) {
            if (opts.action !== "listing_doctor") throw new Error("Missing action");
            opts.callback("browser-challenge");
            return "test-widget";
          }, remove() {}
        }""")
        requests = []
        page.route("**/api/listing-doctor/analyze", lambda route: requests.append(route))
        page.goto(url)
        assert page.title() == "Redbubble & TeePublic SEO Tool to Reach More Buyers | PodPilot"
        if width < 760:
            expect(page.locator(".listing-doctor header nav")).to_be_hidden()
            expect(page.locator(".pp-whatsapp-widget")).to_be_hidden()
        page.get_by_text("Try an example").click()
        expect(page.locator("#original-title")).to_have_value("Funny Cat Shirt for Cat Lovers")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        button = page.get_by_role("button", name="Analyze Listing")
        if not button.is_enabled() and page.get_by_text("Guest checks are unavailable.", exact=False).count():
            expect(button).to_be_disabled()
            page.close()
            continue
        button.click()
        expect(page.get_by_text("Reviewing your listing…")).to_be_visible()
        expect(button).to_be_disabled()
        page.wait_for_timeout(200)
        first = requests.pop()
        assert first.request.headers["x-turnstile-token"] == "browser-challenge"
        first.fulfill(status=503, json={"detail": "Review unavailable"})
        expect(page.get_by_role("alert")).to_contain_text("Review unavailable")
        button.click()
        page.wait_for_timeout(200)
        requests.pop().fulfill(json={
            "overall_score": 80,
            "scores": dict.fromkeys("title description tags keywords repetition completeness".split(), 80),
            "positives": ["Specific subject"], "problems": [], "recommendations": ["Name the color"],
            "optimized": {"title": "Orange Cat", "description": "A sleepy cat.", "tags": ["cat"]},
        })
        expect(page.locator("#optimized-title")).to_have_value("Orange Cat")
        expect(page.get_by_text("Save your analysis and optimize more listings with PodPilot.")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.close()
    browser.close()
server.shutdown()
print("Desktop and mobile checks passed")
