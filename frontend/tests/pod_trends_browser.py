"""Exercise the actual component with a test-only API adapter."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

fixture = """
import {createRoot} from "react-dom/client";
import Trends from "./src/components/PodTrends";
window.mode="loading";
window.get=async(path,{params})=>{
 if(path.endsWith("categories")) return {data:["Animals"]};
 window.filters=params;
 if(mode==="loading") await new Promise(resolve=>window.finish=resolve);
 if(mode==="offline") throw Error();
 const stamp="2026-01-01T00:00:00Z";
 const observation={snapshot_day:"2026-01-01",term:"cat",category:"Animals",keyword:"cat",published_at:stamp,fetched_at:stamp,traffic:"200+",news:[{title:"Source article",url:"https://example.com",publisher:"Publisher"}]};
 const item={...observation,id:"test",country:"US",appearances:2,first_seen:"2025-12-29",status:"Recurring",source_name:"Google Trending Searches",history:[observation]};
 if(path.endsWith("/test"))return {data:item};
 return {data:{state:mode,items:mode==="ready"?[item]:[],last_success:stamp,stale:mode==="ready"}};
};
createRoot(document.querySelector("main")).render(<Trends/>);
"""
build = r"""
require("esbuild").build({stdin:{contents:process.argv[1],resolveDir:process.cwd(),loader:"jsx"},
 bundle:true,jsx:"automatic",outfile:process.argv[2],plugins:[{name:"mock",setup(b){
 b.onResolve({filter:/api\/client/},a=>({path:a.path,namespace:"mock"}));
 b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:
 'export default {get:(...args)=>window.get(...args)}'}));
}}]});
"""
with TemporaryDirectory() as folder, sync_playwright() as pw:
    path = Path(folder)
    subprocess.run(["node","-e",build,fixture,str(path/"app.js")],check=True,cwd=Path(__file__).resolve().parents[1])
    (path/"index.html").write_text('<link rel="stylesheet" href="app.css"><main></main><script src="app.js"></script>')
    browser = pw.chromium.launch()
    for width in [375,1366]:
        page = browser.new_page(viewport={"width":width,"height":820})
        page.goto((path/"index.html").as_uri())
        expect(page.get_by_role("status")).to_be_visible()
        page.evaluate("mode='empty';finish()")
        expect(page.get_by_text("No POD matches")).to_be_visible()
        expect(page.locator("article")).to_have_count(0)
        page.evaluate("mode='offline'")
        page.get_by_label("Time range").select_option("7")
        expect(page.get_by_role("alert")).to_contain_text("unavailable")
        page.evaluate("mode='error'")
        page.get_by_text("Retry").click()
        expect(page.get_by_role("alert")).to_contain_text("failed")
        page.evaluate("mode='ready'")
        page.get_by_label("Category").select_option("Animals")
        expect(page.locator("article")).to_contain_text("200+")
        expect(page.get_by_role("alert")).to_contain_text("Stale")
        assert page.evaluate("filters")==dict(days="7",country="US",source="google",category="Animals")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_text("View details").click()
        dialog = page.get_by_role("dialog")
        expect(dialog).to_contain_text("Source article")
        expect(dialog.get_by_text("Copy search term")).to_be_visible()
        assert dialog.evaluate("d=>d.scrollWidth<=d.clientWidth")
        expect(dialog).to_contain_text("Recurring")
        expect(dialog.get_by_text("Generate design idea")).to_have_count(0)
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
    browser.close()
