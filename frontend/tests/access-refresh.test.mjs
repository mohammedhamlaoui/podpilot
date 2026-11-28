import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Execute the real refresh callback with a pending API response to reproduce
// returning focus from a native file picker while the editor is mounted.
const source = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const start = source.indexOf('const fetchSubscriptionAndAccess = useCallback(');
const end = source.indexOf('}, [isAuthenticated, userId]);', start);
assert.ok(start > 0 && end > start);
const callback = source.slice(start + 'const fetchSubscriptionAndAccess = useCallback('.length, end + 1);
for (const [label, loaded, owner, blocks] of [
  ['file picker focus', true, 'user', false],
  ['initial load', false, '', true],
  ['account switch', true, 'previous-user', true],
]) {
 for (const manageLoading of [false, true]) {
  const loading = [];
  const subscriptionLoading = [];
  let resolve;
  const pending = new Promise(r => { resolve = r; });
  const noop = () => {};
  const context = {
    isAuthenticated: true, userId: 'user', subscriptionRequestRef: {current: 0},
    subscriptionSnapshotRef: {current: {loaded, userId: owner, platformAccess: {teepublic: true}}},
    setSubscriptionLoading: value => subscriptionLoading.push(value), setSubscriptionError: noop,
    setIsLoadingPlatformAccess: value => loading.push(value),
    debugSubscriptionLog: noop, getMySubscription: () => pending,
    getMyPlatformAccess: async () => ({teepublic: true}),
    normalizePlatformAccess: value => value,
    getSubscriptionFlags: () => ({isWorkspaceLocked: false}),
    setSubscriptionSummary: noop, setPlatformAccess: noop,
    setSubscriptionUserId: noop, setSubscriptionLoaded: noop,
    DEFAULT_PLATFORM_ACCESS: {}, console,
  };
  const refresh = vm.runInNewContext(`(${callback})`, context);
  const result = refresh({manageLoading, force: true});
  assert.equal(loading.includes(true), blocks, label);
  assert.equal(subscriptionLoading.includes(true), blocks && manageLoading, label);
  resolve({status: 'active'});
  await result;
  assert.equal(loading.at(-1), false, `${label}: loading settles`);
  assert.equal(subscriptionLoading.at(-1), false, `${label}: subscription loading settles`);
 }
}
console.log('PASS file-picker focus keeps editor mounted; initial/account-switch loading still blocks');
