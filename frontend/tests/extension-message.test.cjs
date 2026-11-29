const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../src/config.js'), 'utf8')
  .replace('import.meta.env.VITE_EXTENSION_ID', 'undefined')
  .replaceAll('export const ', 'const ')
  .replace('export function ', 'function ');

function setup(respond) {
  const messages = [];
  const runtime = {
    lastError: null,
    sendMessage(id, message, callback) {
      messages.push({ id, message });
      const result = respond(id);
      runtime.lastError = result.error ? { message: result.error } : null;
      callback(result.response);
      runtime.lastError = null;
    },
  };
  const send = vm.runInNewContext(`${source}\nsendPodPilotExtensionMessage`, {
    window: { chrome: { runtime } },
    Promise,
    Set,
    Error,
  });
  return { send, messages };
}

test('falls back to the installed unpacked extension', async () => {
  const { send, messages } = setup(id => id === 'lglmgahflnmgjaiiomkgbmigfbponkki'
    ? { response: { ok: true, state: { status: 'running' } } }
    : { error: 'Receiving end does not exist.' });
  const response = await send({ action: 'get_status', marketplace: 'redbubble' });
  assert.equal(response.state.status, 'running');
  assert.equal(messages.at(-1).id, 'lglmgahflnmgjaiiomkgbmigfbponkki');
  await send({ action: 'get_status', marketplace: 'redbubble' });
  assert.equal(messages.at(-1).id, 'lglmgahflnmgjaiiomkgbmigfbponkki');
});

test('does not send an upload command to another extension after a response', async () => {
  const { send, messages } = setup(() => ({ response: { ok: false, error: 'Upload blocked.' } }));
  const response = await send({ action: 'start_queue', designs: [] });
  assert.equal(response.error, 'Upload blocked.');
  assert.equal(messages.length, 1);
});
