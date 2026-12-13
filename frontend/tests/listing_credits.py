"""Exercise credit exhaustion with the real create editors and a fake AI transport."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
fixture = """
import React from "react";
import {createRoot} from "react-dom/client";
import Dashboard from "./src/components/Dashboard";
import WorkspaceLoading from "./src/components/WorkspaceLoading";
import ThemeToggle, {SiteTheme} from "./src/components/ThemeToggle";
function Workspace() {
  const [theme,setTheme]=React.useState("light");
  return <SiteTheme.Provider value={{theme,setTheme}}>
    {location.hash==="#loading" ? <WorkspaceLoading/> :
    <div className="pp-app"><Dashboard redbubbleDesigns={[]} teepublicDesigns={[]} /></div>}
    <ThemeToggle className="standalone-theme"/>
  </SiteTheme.Provider>
}
import Doctor from "./src/components/ListingDoctor";
import {useDesignDoctor} from "./src/components/DesignDoctor";
function Bulk() {
  const doctor=useDesignDoctor("fixture","redbubble");
  const items=[1,2,3].map(id=>({id:String(id),title:"Fox",description:"Sleeping fox",main_tag:"fox"}));
  return <>{doctor.bulk(items)}{doctor.panel}</>;
}
import RB from "./src/components/DesignManager";
import TP from "./src/components/TeePublicDesignManager";
window.calls=0; window.saves=0;
const Manager = location.hash === "#tp" ? TP : RB;
createRoot(document.querySelector("main")).render(["#loading","#dashboard"].includes(location.hash) ? <Workspace/> : location.hash==="#doctor" ? <Doctor/> : location.hash==="#bulk" ? <Bulk/> : <Manager designs={[]} uploadedImages={[]}
  editorMode editorKind="create" autoOpenCreate userId="fixture" onDesignsChange={()=>{}} />);
"""
build = """
require("esbuild").build({stdin:{contents:process.argv[1],loader:"jsx",resolveDir:process.cwd()},
 logLevel:"error",bundle:true,jsx:"automatic",outfile:process.argv[2],define:{"import.meta.env":"{}"},plugins:[{
 name:"mock",setup(b){
 b.onResolve({filter:/AuthContext$|LandingPage$/},()=>({path:"auth",namespace:"mock"}));
 b.onLoad({filter:/auth/,namespace:"mock"},()=>({contents:'exports.useAuth=()=>({user:{id:"test"}});exports.LogoMark=()=>null;'}));
 b.onResolve({filter:/api\\/client$/},()=>({path:"client",namespace:"mock"}));
 b.onLoad({filter:/.*/,namespace:"mock"},()=>({loader:"js",contents:`
 exports.post=async()=>{
   if(++window.calls===1 && location.hash==="#bulk")return {data:{history_id:"saved",overall_score:85}};
   throw {response:{status:402,data:{detail:{code:"AI_TOKENS_EXHAUSTED"}}}};
 };
 exports.createDesign=exports.uploadStandaloneImages=exports.uploadDesignImage=async()=>{window.saves++; throw Error("Unexpected save")};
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
        page.evaluate("document.documentElement.dataset.theme='dark'")
        expect(page.get_by_text("Up to 100 designs per session")).to_be_visible()
        png=(root/"public/brand/podpilot-icon.png").read_bytes()
        page.locator('input[type="file"]').first.set_input_files([
            {"name":f"art-{i}.png","mimeType":"image/png","buffer":png} for i in range(3)])
        card=page.locator(".create-config-card").first
        expect(card).to_have_css("border-radius", "20px")
        assert int(card.evaluate("e=>parseInt(getComputedStyle(e).paddingLeft)")) >= 14
        for selector, color in [(".ai-generate-button", "rgb(36, 26, 55)"),
                                (".local-design-remove-button-header", "rgb(33, 33, 38)")]:
            expect(page.locator(selector).first).to_have_css("background-color", color)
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
        save=page.get_by_role("button", name="Save all designs")
        if platform=="rb":
            link=page.get_by_role("textbox",name="Copy Link")
            icon=page.get_by_role("button",name="Open copy link")
            for width in [390,1280]:
                page.set_viewport_size({"width":width,"height":820})
                field, button=link.bounding_box(),icon.bounding_box()
                assert field["x"]+field["width"]<=button["x"] and abs(field["y"]-button["y"])<4,(field,button)
                assert button["x"]+button["width"]<=width
            link.fill("plain text")
            expect(icon).to_be_disabled()
            save.click()
            expect(page.locator(".alert-error").filter(has_text="valid Redbubble design link").first).to_be_visible()
            link.fill("https://www.redbubble.com/portfolio/images/123-art/duplicate")
            expect(icon).to_be_enabled()
            page.get_by_role("button",name="Next design").first.click()
            link.fill("https://redbubble.com/people/artist/works/456-example")
        save.click()
        expect(page.locator(".alert-error").filter(has_text="Design 3 of 3").first).to_be_visible()
        assert page.evaluate("window.saves")==0
        print(platform, "PASS")
        page.close()
    for mode in ["doctor","bulk"]:
        page=browser.new_page(viewport={"width":390,"height":820})
        page.set_default_timeout(3000)
        page.on("pageerror", lambda e: print(e))
        page.goto((path/"index.html").as_uri()+"#"+mode)
        if mode=="doctor":
            page.get_by_text("Try an example").click()
            page.get_by_role("button",name="Analyze Listing").click()
        else:
            page.get_by_text("Check listings (3)").click()
            page.get_by_text("Check 3 ·").click()
        panel=page.get_by_role("dialog",name="Out of AI credits")
        expect(panel.get_by_text("You’re out of AI credits")).to_be_visible()
        expect(panel.get_by_role("link")).to_have_attribute("target","_blank")
        page.keyboard.press("Escape")
        expect(panel).to_have_count(0)
        assert page.evaluate("window.calls")== (2 if mode=="bulk" else 1)
        if mode=="bulk":
            expect(page.get_by_text("Saved",exact=True)).to_be_visible()
        print(mode,"PASS")
        page.close()
    for mode in ["loading","dashboard"]:
        page=browser.new_page()
        page.set_default_timeout(3000)
        page.goto((path/"index.html").as_uri()+"#"+mode)
        for css in (root/"dist/assets").glob("*.css"):
            page.add_style_tag(path=str(css))
        expect(page.locator(".standalone-theme")).to_be_hidden()
        if mode=="loading":
            expect(page.locator(".pp-session-launch")).to_be_visible()
        else:
            expect(page.locator(".pp-dash-theme-toggle + .pp-header-profile-btn")).to_be_visible()
            page.get_by_role("button",name="Switch to dark mode").click()
            expect(page.get_by_role("button",name="Switch to light mode")).to_be_visible()
        print(mode,"PASS")
        page.close()
    browser.close()
