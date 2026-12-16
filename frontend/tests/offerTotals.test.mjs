import test from "node:test";
import assert from "node:assert/strict";
import { offerTotals } from "../src/lib/offerTotals.js";

const data = {transaction_id:"txn", currency_code:"USD", recurring_totals:{total:8.99},
  totals:{subtotal:8.99, discount:6.74, tax:0, total:2.25, balance:2.25}};
test("first month and renewal match the 75% checkout", () => {
  assert.deepEqual(offerTotals(data,"txn"), {transactionId:"txn", original:"$8.99", savings:"$6.74",
    tax:"$0.00", credit:null, due:"$2.25", renewal:"$8.99"});
});
test("use Paddle rounding and updated taxes for arbitrary offers", () => {
  for (const [discount,total] of [[4.50,4.49],[3.33,5.66]]) {
    const event={...data,totals:{subtotal:8.99,discount,tax:0.25,total:total+0.25}};
    assert.equal(offerTotals(event,"txn").due,"$"+(total+0.25).toFixed(2));
  }
});
test("ignore stale or undiscounted checkouts", () => {
  assert.equal(offerTotals(data,"other"),null);
  assert.equal(offerTotals({...data,totals:{...data.totals,discount:0}},"txn"),null);
  assert.equal(offerTotals(null,"txn"),null);
});
