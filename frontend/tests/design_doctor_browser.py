"""Exercise the real drawer and queue against a local, deterministic transport."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

fixture = """
import React from "react";
import {createRoot} from "react-dom/client";
import {EditorDoctor, DesignPicker} from "./src/components/DesignDoctor";
const designs=["redbubble","teepublic"].map((marketplace,i)=>({marketplace,id:"d"+i,
  title:"Cat "+i,description:"Cat drawing",main_tag:"cat",primary_tag:"cat",supporting_tags:"pet"}));
window.calls=[];
window.transport={get:async()=>({data:[]}),post:async(_,data)=>{
  window.calls.push(data.design_id);
  return {data:{history_id:"test",overall_score:84,optimized:{title:"Kitten",description:"Small kitten",tags:["kitten","cute"]},
   scores:{title:90,description:80,tags:80,keywords:82,completeness:90,repetition:84},positives:["Good"],problems:[],recommendations:["Improve"]}};
}};
window.designs=designs;
function Demo(){
 const [form,setForm]=React.useState(designs[1]);
 return <><output>{form.title} {form.primary_tag}</output>
 <EditorDoctor design={designs[1]} marketplace="teepublic" userId="test" form={form} update={patch=>setForm(f=>({...f,...patch}))}/>
 <DesignPicker userId="test" onPick={()=>{}}/></>;
}
createRoot(document.querySelector("main")).render(<Demo/>);
"""
build = """
require("esbuild").build({stdin:{contents:process.argv[1],resolveDir:process.cwd(),loader:"jsx"},
 bundle:true,jsx:"automatic",outfile:process.argv[2],plugins:[{name:"mock",setup(b){
 b.onResolve({filter:/api\\/client|CachedThumbnail|doctorEvents/},a=>({path:a.path,namespace:"mock"}));
 b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:a.path.includes("client")?
 'export default {get:(...a)=>window.transport.get(...a),post:(...a)=>window.transport.post(...a)};export const listDesigns=async()=>({designs:window.designs})':
 'export default ()=>null;export const track=()=>{}'}));
}}]});
"""
with TemporaryDirectory() as folder, sync_playwright() as pw:
    path = Path(folder)
    subprocess.run(["node","-e",build,fixture,str(path/"app.js")],check=True,cwd=Path(__file__).resolve().parents[1])
    (path/"index.html").write_text('<link rel="stylesheet" href="app.css"><main></main><script src="app.js"></script>')
    browser = pw.chromium.launch()
    for width in [375,1366]:
        page = browser.new_page(viewport={"width":width,"height":820})
        page.set_default_timeout(4000)
        page.on("pageerror",lambda e: print(e))
        page.goto((path/"index.html").as_uri())
        page.locator("main > .dd-button").click()
        panel = page.get_by_role("dialog")
        panel.get_by_text("Check listing",exact=False).last.click()
        panel.get_by_text("Apply title",exact=True).click()
        expect(page.locator("output")).to_have_text("Kitten cat")
        panel.get_by_text("Apply all improvements").click()
        expect(page.locator("output")).to_have_text("Kitten kitten")
        panel.get_by_text("Undo changes").click()
        expect(page.locator("output")).to_have_text("Cat 1 cat")
        assert panel.evaluate("el=>el.scrollWidth <= el.clientWidth")
        panel.get_by_label("Close review").click()
        for checkbox in page.get_by_role("checkbox").all():
            checkbox.check()
        page.get_by_text("Check listings (2)").click()
        panel.get_by_text("Check 2 · 2 credits").click()
        expect(panel.get_by_text("Saved",exact=True)).to_have_count(2)
        assert page.evaluate("window.calls")==["d1","d0","d1"]
        page.close()
        print("Drawer, draft edits, undo and bulk passed",width)
    browser.close()
