"""Exercise credit exhaustion with the real create editors and a fake AI transport."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
fixture = """
import React from "react";
import {createRoot} from "react-dom/client";
import RB from "./src/components/DesignManager";
import TP from "./src/components/TeePublicDesignManager";
window.calls=0;
const Manager = location.hash === "#tp" ? TP : RB;
createRoot(document.querySelector("main")).render(<Manager designs={[]} uploadedImages={[]}
  editorMode editorKind="create" autoOpenCreate userId="fixture" onDesignsChange={()=>{}} />);
"""
build = """
require("esbuild").build({stdin:{contents:process.argv[1],loader:"jsx",resolveDir:process.cwd()},
 logLevel:"error",bundle:true,jsx:"automatic",outfile:process.argv[2],define:{"import.meta.env":"{}"},plugins:[{
 name:"mock",setup(b){
 b.onResolve({filter:/api\\/client$/},()=>({path:"client",namespace:"mock"}));
 b.onLoad({filter:/.*/,namespace:"mock"},()=>({loader:"js",contents:`
 exports.get = async()=>({data:[]}); exports.generateDraftListingContent = async()=>{
     if(++window.calls>2)throw {response:{status:402,data:{detail:{code:"AI_TOKENS_EXHAUSTED"}}}};
     return {title:"Mountain sunset with pines",description:"A bright orange sunset behind snow-capped mountains and evergreen trees.",main_tag:"mountains",primary_tag:"mountains",supporting_tags:"sunset, hiking, forest, camping, landscape, pine trees, nature, outdoors, alpine, rocky mountain"};
   };

 `}));
 }}]});
"""
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    path = Path(tmp)
    subprocess.run(["node","-e",build,fixture,str(path/"app.js")],check=True,cwd=root)
    (path/"index.html").write_text('<main></main><script src="app.js"></script>')
    browser = pw.chromium.launch()
    for platform,width in [("rb",1280),("tp",390)]:
        page=browser.new_page(viewport={"width":width,"height":820})
        page.set_default_timeout(3500)
        page.on("pageerror", lambda e: print(e))
        page.goto((path/"index.html").as_uri()+"#"+platform)
        for css in (root/"dist/assets").glob("*.css"):
            page.add_style_tag(path=str(css))
        png=(root/"public/brand/podpilot-icon.png").read_bytes()
        page.locator('input[type="file"]').first.set_input_files([
            {"name":f"art-{i}.png","mimeType":"image/png","buffer":png} for i in range(3)])
        def generate(label):
            page.get_by_text("AI Listing",exact=True).first.click()
            page.get_by_text(label,exact=True).first.click()
        generate("Generate for all designs")
        dialog=page.get_by_role("dialog",name="Listing generation")
        expect(dialog.get_by_text("Generated 2 of 3 listings")).to_be_visible()
        expect(dialog.get_by_text("You’re out of AI credits")).to_be_visible()
        expect(dialog.get_by_text("art-2.png")).to_be_visible()
        dialog.get_by_role("button",name="Close").click()
        generate("Generate current design")
        expect(page.get_by_text("You’re out of AI credits")).to_be_visible()
        assert page.evaluate("window.calls")==4
        page.get_by_role("button", name="Dismiss", exact=True).click()
        generate("Generate for all designs")
        expect(dialog.get_by_text("Generated 0 of 3 listings")).to_be_visible()
        expect(dialog.get_by_text("You’re out of AI credits")).to_be_visible()
        expect(dialog.get_by_role("link", name="Get 1,000 AI credits")).to_have_attribute("target","_blank")
        assert page.evaluate("window.calls")==5
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        print(platform, "PASS")
        page.close()
    browser.close()
