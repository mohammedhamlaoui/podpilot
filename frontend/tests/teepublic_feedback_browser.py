from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

fixture = """
import {createRoot} from "react-dom/client";
import Editor from "./src/components/TeePublicEditor";
import "./src/styles.css";
const designs = [{id:"1",title:"One"},{id:"2",title:"Two"}];
createRoot(document.querySelector('main')).render(<Editor designs={designs} activeIndex={0}
  uploadedImages={[]} onDesignsChange={()=>{}} onActiveIndexChange={()=>{}} />);
"""
build = r"""
require('esbuild').build({stdin:{contents:process.argv[1],resolveDir:process.cwd(),loader:"jsx"},
 bundle:true,external:['/icons/*','/brand/*'],jsx:"automatic",outfile:process.argv[2],
 define:{"import.meta.env":"{}"},plugins:[{name:"mock",setup(b){
 b.onResolve({filter:/api\/client/},a=>({path:a.path,namespace:"mock"}));
 b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:
 'const save=async()=>{if(window.fail)throw Error("Paste failed.");return {designs:[]}};module.exports={updateDesign:save,batchUpdateDesigns:save,listDesigns:save}'}));
}}]});
"""
with TemporaryDirectory() as folder, sync_playwright() as pw:
    path = Path(folder)
    subprocess.run(["node","-e",build,fixture,str(path/"app.js")],check=True,cwd=Path(__file__).resolve().parents[1])
    (path/"index.html").write_text('<link rel="stylesheet" href="app.css"><main></main><script src="app.js"></script>')
    browser = pw.chromium.launch()
    page = browser.new_page()
    page.on("pageerror", lambda e: print(str(e)[:180]))
    page.set_default_timeout(3000)
    page.goto((path/"index.html").as_uri())
    def click(text):
        page.get_by_text(text,exact=True).click()
    for menu,label in [("All Config","All Config"),("Products Only","Products"),("Adult Content Only","Adult Content"),("Colors Only","Colors")]:
        click("Copy" if menu=="All Config" else "Copied")
        click("Copy "+menu)
        expect(page.get_by_role("status")).to_have_text(label+" copied.")
    click("Paste")
    click("Paste to Current Design")
    expect(page.get_by_role("status")).to_have_text("Pasted Colors to current design.")
    click("Pasted")
    click("Paste to All Designs")
    expect(page.get_by_role("status")).to_have_text("Pasted Colors to all 2 designs.")
    page.evaluate("window.fail=true")
    click("Pasted")
    click("Paste to Current Design")
    expect(page.get_by_role("alert")).to_have_text("Paste failed.")
    page.evaluate("() => { Storage.prototype.setItem=()=>{throw Error('Storage disabled')} }")
    click("Copy")
    click("Copy Colors Only")
    expect(page.get_by_role("alert")).to_contain_text("Could not copy settings")
    browser.close()
