"""Run with python tests/trademark_review_browser.py from frontend."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright, expect

fixture = """
import { createRoot } from 'react-dom/client';
import Review from './src/components/TrademarkReview';
import './src/styles.css';
const record = { matched_term:"legend", trademark:"LEGEND", classification:"025", status:"LIVE", serial:"50007399" };
const results = [
 {designId:"a",designLabel:"A",listing:{title:"Llama Legend Singing Microphone Crystal Crown",description:"Legendary. Moon!"},matches:[
 {...record,status:"DEAD",serial:"12345678"},record,{matched_term:"moon",status:"DEAD"}]},
 {designId:"b",designLabel:"B",listing:{primary_tag:"Fox"},matches:[{matched_term:"fox",status:"UNKNOWN"}]}
];
const root = createRoot(document.querySelector('main'));
window.checkAgain = () => root.render(<Review results={[...results]} designId="a" openReport={()=>window.opened=true}/>);
window.checkAgain();
"""
with TemporaryDirectory() as folder, sync_playwright() as pw:
    path = Path(folder)
    subprocess.run(["node","-e", """require('esbuild').buildSync({stdin:{contents:process.argv[1],
      resolveDir:process.cwd(),loader:'jsx'},bundle:true,external:['/icons/*','/brand/*'],jsx:'automatic',outfile:process.argv[2]})""",
      fixture,str(path/"app.js")],check=True,cwd=Path(__file__).resolve().parents[1])
    (path/"index.html").write_text('<meta charset="utf-8"><link rel="stylesheet" href="app.css"><main class="tp-tab-content"></main><script src="app.js"></script>')
    browser = pw.chromium.launch()
    for width in [360, 720]:
        page = browser.new_page(viewport={"width":width,"height":820})
        page.goto((path/"index.html").as_uri())
        word = page.get_by_role("button", name="Legend · Live match")
        expect(word).to_have_count(1)
        word.press("Enter")
        expect(page.get_by_text("LIVE · Class 025")).to_be_visible()
        link = page.get_by_role("link",name="Open in USPTO")
        assert "tsdr.uspto.gov/#caseNumber=50007399&" in link.get_attribute("href")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_label("USPTO record").select_option("1")
        assert "caseNumber=12345678&" in link.get_attribute("href")
        page.get_by_role("button",name="Close match details").click()
        expect(word).to_be_focused()
        page.get_by_role("button", name="Moon · Dead record").click()
        expect(link).to_have_count(0)
        page.get_by_label("Checked listing with matches").select_option("1")
        expect(word).to_have_count(0)
        page.get_by_role("button",name="Fox · Check status").click()
        page.get_by_text("Full report (4)").click()
        assert page.evaluate("window.opened")
        page.get_by_role("button", name="Hide trademark check").click()
        expect(page.get_by_role("region", name="Trademark review")).to_have_count(0)
        show = page.get_by_role("button", name="Show results for trademark check")
        expect(show).to_be_focused()
        show.press("Enter")
        expect(page.get_by_role("region", name="Trademark review")).to_be_focused()
        expect(page.get_by_role("button", name="Fox · Check status")).to_be_visible()
        expect(page.get_by_role("region", name="Match details")).to_be_visible()
        expect(show).to_have_count(0)
        page.get_by_role("button", name="Hide trademark check").click()
        page.evaluate("window.checkAgain()")
        expect(word).to_be_visible()
        print(width, "passed")
    browser.close()


