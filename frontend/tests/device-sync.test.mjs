import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const lib = await readFile(new URL("../src/lib/deviceSession.js", import.meta.url), "utf8");
const client = await readFile(new URL("../src/api/client.js", import.meta.url), "utf8");

function setup() {
  const calls = [];
  const conflicts = [];
  const window = new EventTarget();
  let id = "web-device";
  const conflict = { response: { status: 409, data: { detail: {
    code: "device_already_active", message: "Other session",
  } } } };
  const globals = {
    window, Event, setTimeout, clearTimeout,
    localStorage: { getItem: () => id, setItem: (_, value) => { id = value; } },
    notifyUploadDeviceConflict: message => conflicts.push(message),
    api: { post: async (url, body) => {
      calls.push([url,body.device_id]);
      if (body.device_id === "web-device") throw conflict;
      return { data: { status: "active" } };
    } },
  };
  const registration = client.slice(client.indexOf("export async function registerDevice"), client.indexOf("export async function switchDevice"));
  const register = vm.runInNewContext((lib + registration).replaceAll("export ", "") + "\nregisterDevice", globals);
  window.addEventListener("podpilot:check-local-device", () => {
    window.dispatchEvent(new Event("reconcile"));
    window.dispatchEvent(new Event("podpilot:device-checked"));
  });
  return { calls, conflicts, register, globals, conflict };
}

test("a recovered local ID gets one registration retry without switching", async () => {
  const { calls, conflicts, register, globals } = setup();
  globals.window.addEventListener("reconcile", () => globals.localStorage.setItem("", "local-owner"));
  assert.equal((await register()).status, "active");
  assert.deepEqual(calls, [["/api/device/register", "web-device"], ["/api/device/register", "local-owner"]]);
  assert.deepEqual(conflicts, []);
});

test("a different session prompts once and never switches automatically", async () => {
  const { calls, conflicts, register, conflict } = setup();
  await assert.rejects(register(), error => error === conflict);
  assert.deepEqual(calls, [["/api/device/register", "web-device"]]);
  assert.deepEqual(conflicts, ["Other session"]);
});

test("network failure never prompts a switch", async () => {
  const { globals, conflicts, register } = setup();
  globals.api.post = async () => { throw new Error("offline"); };
  await assert.rejects(register(), /offline/);
  assert.deepEqual(conflicts, []);
});
