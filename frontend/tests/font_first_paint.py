"""Run after npm run build. Simulate a cold cache with delayed fonts."""
import asyncio
import os
from pathlib import Path
from playwright.async_api import async_playwright


async def check():
    # Capture the actual frame while the font requests are deliberately stalled.
    os.environ["PW_TEST_SCREENSHOT_NO_FONTS_READY"] = "1"
    dist = Path(__file__).resolve().parents[1] / "dist"
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        for width, path in [(1280, "index"), (390, "pricing")]:
            page = await browser.new_page(viewport={"width": width, "height": 850})
            release = asyncio.Event()
            requests = []

            async def serve(route):
                url = route.request.url
                if not url.startswith("http://localhost:4555/"):
                    return await route.abort()
                file = dist / url.split("4555/")[1].split("?")[0]
                if file.suffix == ".woff2":
                    requests.append(file.name)
                    await release.wait()
                if file.suffix == ".js" or not file.is_file():
                    return await route.abort()
                await route.fulfill(path=file)

            await page.route("**/*", serve)
            await page.goto(f"http://localhost:4555/{path}.html", wait_until="domcontentloaded")
            heading = page.locator("h1").first
            await heading.wait_for()
            await page.wait_for_timeout(350)
            box = await heading.bounding_box()
            early = await page.screenshot(clip=box)
            await heading.evaluate("e => e.style.visibility = 'hidden'")
            empty = await page.screenshot(clip=box)
            await heading.evaluate("e => e.style.visibility = ''")
            print(path, "fallback visible:", early != empty)
            release.set()
            await page.evaluate("document.fonts.ready")
            print(path, len(requests), await heading.evaluate("e => getComputedStyle(e).fontFamily"))
            assert early == empty
            assert len(requests) == len(set(requests)) == 4
            assert await page.evaluate("document.fonts.check('700 16px Inter')")
            assert await page.screenshot(clip=await heading.bounding_box()) != empty
            await page.close()
        await browser.close()


if __name__ == "__main__":
    asyncio.run(check())

