import test from "node:test";
import assert from "node:assert/strict";
import { checkoutPath, planDestination, readSelection, rememberSignIn, rememberSignup, signupSelection, clearSignup } from "../src/lib/checkoutReturn.js";

const origin = "https://podpilot.space";
const data = new Map();
globalThis.window = { location: { origin }, localStorage: {
  getItem: key => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, value),
  removeItem: key => data.delete(key),
} };

test("only known subscriptions can return to checkout", () => {
  for (const search of ["?plan=constructor&billing=monthly", "?plan=redbubble&billing=other", "?next=https://example.com"]) {
    assert.equal(readSelection({ search }), null);
  }
});
test("guest, returning and signed-in paths preserve the selection", () => {
  for (const plan of ["redbubble", "teepublic", "all-platforms"]) {
    for (const billing of ["monthly", "annual"]) {
      data.clear();
      const selection = { plan, billing };
      for (const [signedIn, route] of [[false,"/signup"], [false,"/login"], [true,"/checkout"]]) {
        assert.equal(planDestination(signedIn, selection), route + "?plan=" + plan + "&billing=" + billing);
        rememberSignIn();
      }
    }
  }
});
test("confirmation is account-bound, expires and preserves one discount", () => {
  for (const suffix of ["monthly&intro=abc", "annual&promo=A%2BB", "monthly#reward=private"]) {
    const path = "/checkout?plan=all-platforms&billing=" + suffix;
    const selection = readSelection(new URL(path, origin));
    rememberSignup("account", selection);
    assert.equal(signupSelection("other"), null);
    assert.equal(checkoutPath("/checkout", signupSelection("account")), path);
    clearSignup("account");
    assert.equal(signupSelection("account"), null);
    rememberSignup("account", selection);
    const key = "pp:signup-checkout";
    data.set(key, JSON.stringify({ ...JSON.parse(data.get(key)), until: 1 }));
    assert.equal(signupSelection("account"), null);
  }
});
