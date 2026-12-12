import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../src/auth/useLoginPresence.js", import.meta.url), "utf8");
const calls = [];
const logouts = [];
let timer, cleanup, revoked = false, current = "first";
const globals = {
  AbortController, setTimeout: () => 1,
  document: { addEventListener() {}, removeEventListener() {} },
  window: { setInterval(fn) { timer = fn; }, clearInterval() { timer = null; } },
  fetch: async (url, opts) => {
    calls.push({url, opts});
    return { status: revoked ? 401 : 200, json: async () => ({detail:"login_session_revoked"}) };
  },
};
const context = vm.createContext(globals);
const hook = new vm.SourceTextModule(source, {context, initializeImportMeta(meta) { meta.env = {}; }});
const mocks = {
  useEffect(fn) { cleanup = fn(); },
  sendPodPilotExtensionMessage: async () => ({ok:true}),
  getDeviceId: () => "browser",
  supabase: {auth:{
    getSession: async () => ({data:{session:{access_token:current}}}),
    signOut: async opts => logouts.push(opts.scope)
  }}
};
await hook.link(() => new vm.SyntheticModule(Object.keys(mocks), function () {
  for (const [k,v] of Object.entries(mocks)) this.setExport(k,v);
}, {context}));
await hook.evaluate();
hook.namespace.default(null);
assert.equal(calls.length, 0);
hook.namespace.default({access_token:"first"});
await new Promise(resolve => setImmediate(resolve));
assert.equal(calls.length, 1);
assert.equal(calls[0].url, "/api/device/presence?connected=true");
assert.equal(calls[0].opts.headers.Authorization, "Bearer first");
assert.equal(calls[0].opts.headers["X-PodPilot-Device-Id"], "browser");
revoked = true;
current = "second";
await timer();
assert.deepEqual(logouts, []);
current = "first";
await timer();
assert.deepEqual(logouts, ["local"]);
cleanup();
assert.equal(timer, null);
assert.ok(calls[0].opts.signal.aborted);
