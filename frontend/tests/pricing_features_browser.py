"""Run after npm run build to check the actual pricing page."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

dist = Path(__file__).resolve().parents[1] / "dist"

def serve(route):
    url = urlparse(route.request.url)
    path = dist / ("pricing.html" if url.path == "/pricing" else url.path.lstrip("/"))
    if url.hostname == "podpilot.space" and path.is_file():
        route.fulfill(path=path)
    else:
        route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width in (375, 1440):
        page = browser.new_page(viewport={"width":width,"height":920}, has_touch=width < 500)
        page.route("**/*", serve)
        page.set_default_timeout(4000)
        page.goto("https://podpilot.space/pricing")
        buttons = page.locator(".pricing-feature-info")
        for period in ("Monthly", "Annual"):
            page.get_by_role("button", name=period).first.click()
            guarantees = page.locator('.plan-confidence a[href="/refund-policy"]')
            expect(guarantees).to_have_count(3)
            for link in guarantees.all():
                expect(link).to_be_visible()
                expect(link).to_contain_text("7-day money-back guarantee")
            for card in page.locator(".landing-pricing-card").all():
                expect(card.get_by_text("POD Trends", exact=True)).to_be_visible()
            expect(buttons).to_have_count(21)
            assert len(set(buttons.evaluate_all("bs=>bs.map(b=>b.getAttribute('aria-describedby'))"))) == 21
            for i in range(21):
                button = buttons.nth(i)
                expect(button.locator("svg")).to_be_visible()
                assert button.evaluate("""b => b.matches('li > button:first-child') &&
                    b.getBoundingClientRect().right <= b.nextElementSibling.getBoundingClientRect().left""")
                if width < 500:
                    button.tap()
                else:
                    button.hover()
                tip = button.get_by_role("tooltip")
                expect(tip).to_be_visible()
                box = tip.bounding_box()
                assert box["x"] >= 0 and box["x"] + box["width"] <= width + 1
                button.press("Escape")
                expect(tip).to_be_hidden()
            print(width, period, "passed")
        page.close()
    browser.close()
