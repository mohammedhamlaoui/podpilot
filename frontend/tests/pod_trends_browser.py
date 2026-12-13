"""Exercise the actual component with a test-only API adapter."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

fixture = """
import {createRoot} from "react-dom/client";
import Trends from "./src/components/PodTrends";
window.mode="loading";
window.get=async(path,{params}={})=>{
 if(path.endsWith("pinterest"))return {data:{state:"ready",items:["cats & dogs"],updated:"2026-01-01T10:00:00Z"}};
 if(path.endsWith("categories")) return {data:["Animals"]};
 window.filters=params;
 if(mode==="loading") await new Promise(resolve=>(window.finishers??=[]).push(resolve));
 if(mode==="offline") throw Error();
 const stamp="2026-01-01T00:00:00Z";
 const observation={snapshot_day:"2026-01-01",term:"cat",category:"Animals",keyword:"cat",published_at:stamp,fetched_at:stamp,traffic:"200+",news:[{title:"Source article",url:"https://example.com",publisher:"Publisher"}]};
 if(path.endsWith("events"))return {data:{items:[{term:params.source==="nasa"?"Test flyby":"Test holiday",date:"2027-01-01",source_url:"https://example.org"}],state:"ready"}}; const item={source:params.source,...observation,id:"test",country:"US",appearances:2,first_seen:"2025-12-29",status:"Recurring",source_name:"Google Trending Searches",history:[observation]};
 if(params.source==="wiki"){
  Object.assign(item,{niche:"Cat enthusiasts",topic_count:1,views_ceil:800,keyword:"cat",related:["cats"],qid:"Q146",period_end:"2026-01-01",history:[{...observation,views_ceil:800,article_url:"https://example.org"}]});
 }
 if(path.endsWith("/test"))return {data:item};
 return {data:{total:1,matches:1,new_topics:0,state:mode,items:mode==="ready"?[item]:[],last_success:stamp,stale:mode==="ready"}};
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
        expect(page.get_by_role("status")).to_have_count(2)
        page.evaluate("mode='empty';finishers.forEach(f=>f())")
        expect(page.get_by_text("No matching topics")).to_have_count(2)
        expect(page.get_by_text("Search Pinterest")).to_have_attribute("href", "https://www.pinterest.com/search/pins/?q=cats%20%26%20dogs")
        page.evaluate("mode='offline'")
        page.get_by_label("Data source").select_option("google")
        expect(page.get_by_role("alert")).to_contain_text("unavailable")
        page.evaluate("mode='error'")
        page.get_by_text("Retry").click()
        expect(page.get_by_text("Refresh failed.",exact=False)).to_be_visible()
        page.evaluate("mode='ready'")
        page.get_by_label("Category").select_option("Animals")
        expect(page.locator("article")).to_contain_text("200+")
        expect(page.get_by_role("alert")).to_contain_text("Stale")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_text("View details").click()
        dialog = page.get_by_role("dialog")
        expect(dialog).to_contain_text("Source article")
        expect(dialog).to_contain_text("Search USPTO")
        assert dialog.evaluate("d=>d.scrollWidth<=d.clientWidth")
        page.keyboard.press("Escape")
        page.get_by_text("POD Opportunities").click()
        expect(page.locator("article")).to_have_count(2)
        assert page.evaluate("filters.pod")
        page.get_by_label("Data source").select_option("wiki")
        expect(page.get_by_text("Cat enthusiasts",exact=True)).to_be_visible()
        page.get_by_text("View details").click()
        expect(dialog).to_contain_text("Wikidata")
        expect(dialog.get_by_text("Search Pinterest")).to_have_attribute("href", "https://www.pinterest.com/search/pins/?q=Cat%20enthusiasts")
        dialog.get_by_label("Research keyword").select_option(label="cats")
        expect(dialog.get_by_text("Search TikTok")).to_have_attribute("href", "https://www.tiktok.com/search?q=cats")
        expect(dialog.get_by_role("img")).to_be_visible()
        page.keyboard.press("Escape")
        page.get_by_text("Upcoming Events").click()
        expect(page.get_by_text("Test flyby")).to_be_visible()
        expect(page.get_by_text("Test holiday")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    browser.close()
