"""Run from frontend after building with VITE_TURNSTILE_SITE_KEY=fixture."""
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import os,threading
os.chdir("dist")
server=ThreadingHTTPServer(("127.0.0.1",0),SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page()
 p.route("**/*",lambda r:r.continue_() if "127.0.0.1" in r.request.url else r.abort())
 p.route("**/contact",lambda r:r.fulfill(path="index.html",content_type="text/html"))
 p.add_init_script("window.turnstile={render:(target,opts)=>{if(opts.action==='contact') opts.callback('mock')}, remove:()=>{}}")
 p.goto(f"http://127.0.0.1:{server.server_port}/contact")
 p.set_default_timeout(3000)
 for k,v in dict(firstName="Test",lastName="Example",email="test@example.com",message="test only").items():
  p.locator('[name='+k+']').first.fill(v)
 p.locator('select[name=topic]').select_option('technical')
 def respond(route):
  assert set(route.request.post_data_json)=={'email','message','firstName','lastName','topic'}
  assert route.request.headers['x-turnstile-token']=='mock'
  route.fulfill(status=status,json={'sent':status==200})
 p.route('**/api/contact',respond)
 for status in [502,200]:
  p.evaluate("""document.querySelector('.contact-form-card').insertAdjacentHTML('beforeend','<input type="hidden" name="cf-turnstile-response" value="mock">')""")
  p.locator('.contact-submit').click()
  p.get_by_text('Could not confirm delivery' if status==502 else 'Message sent.',exact=False).first.wait_for()
  assert p.locator('textarea[name=message]').input_value()==('test only' if status==502 else '')
 print("form passed")
 for route in ["contact","listing-doctor","affiliate-program","login","pricing","help-center","blog","teepublic-automation-tool","privacy-policy"]:
  page_file = route + ".html" if os.path.exists(route + ".html") else "index.html"
  p.route("**/"+route,lambda r:r.fulfill(path=page_file,content_type="text/html"))
  p.goto(f"http://127.0.0.1:{server.server_port}/"+route)
  for width in [390,1440]:
   p.set_viewport_size(dict(width=width,height=820))
   p.wait_for_timeout(170)
   t=p.locator(".theme-toggle-btn:visible")
   print(route,width,t.count(),p.evaluate("document.documentElement.scrollWidth"))
   assert t.count()==1
   t.click()
   p.wait_for_timeout(250)
   assert p.evaluate("document.documentElement.dataset.theme")==("dark" if width==390 else "light")
   if route=='contact' and width==390:
    print(p.evaluate("""['.contact-card','.contact-section','.contact-info-row','.contact-field span','select'].map(s=>{let c=getComputedStyle(document.querySelector(s));return [c.backgroundColor,c.color]})"""))
