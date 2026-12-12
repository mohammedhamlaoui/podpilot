"""Regression checks against the production CSS after npm run build."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

dist = Path(__file__).resolve().parents[1] / "dist"
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.set_content("""<div class="pp-app">
      <aside class="pp-sidebar"><nav class="pp-sidebar-nav">
        <button class="pp-sidebar-btn pp-sidebar-btn-active"><svg class="ui-icon"></svg>
        <span class="pp-sidebar-label">Listing Doctor</span></button>
      </nav></aside>
      <main class="pp-main"><div style="width:280px">
        <div class="create-preview create-sticker-preview"><img></div>
        <div class="create-preview teepublic-shirt-preview"><img></div>
        <div class="edit-preview-card"><div class="design-preview-frame"><img></div></div>
        <div class="tp-preview"><div class="design-preview-frame teepublic-shirt-preview"><img class="tp-preview-img"></div></div>
      </div></main></div>""")
    for css in (dist / "assets").glob("*.css"):
        page.add_style_tag(path=str(css))
    page.keyboard.press("Tab")
    expect(page.locator(".pp-sidebar-label")).to_be_visible(timeout=2500)
    page.emulate_media(reduced_motion="reduce")
    expect(page.locator(".pp-sidebar")).to_have_css("transition-duration","0s")
    for width in (1280,375):
        page.set_viewport_size({"width":width,"height":900})
        for size in [(200,800),(800,200),(400,400)]:
            bounds = page.locator("main img").evaluate_all("""async (images, [w,h]) => {
                const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"/>';
                return Promise.all(images.map(async img => {
                    img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
                    await img.decode();
                    const r=img.getBoundingClientRect(), box=img.parentElement.getBoundingClientRect();
                    return [getComputedStyle(img).objectFit,r.width,r.height,r.left-box.left,
                        box.right-r.right,r.top-box.top,box.bottom-r.bottom];
                }));
            }""",size)
            assert len(bounds)==4
            for fit,w,h,*edges in bounds:
                assert fit=="contain" and min(w,h)>50 and min(edges)>=-0.1, bounds
    browser.close()
    print("All four preview containers, three image shapes, two viewport widths and keyboard navigation passed.")
