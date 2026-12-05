import assert from "node:assert/strict";
import test from "node:test";
import { compareAskingPrice } from "../lib/valuation-price-comparison.ts";

test("maps the asking-price markers to the empirical range and reports a rounded median-relative percentage", () => {
  assert.deepEqual(compareAskingPrice(9_000, 9_000, 10_000, 12_000), { differencePct: -10, band: "within", position: 20 });
  assert.deepEqual(compareAskingPrice(10_000, 9_000, 10_000, 12_000), { differencePct: 0, band: "within", position: 50 });
  assert.deepEqual(compareAskingPrice(12_000, 9_000, 10_000, 12_000), { differencePct: 20, band: "within", position: 80 });
  assert.equal(compareAskingPrice(9_990, 9_000, 10_000, 12_000).differencePct, -0.1);
});

test("clamps extreme prices, rejects malformed ranges and handles one-price distributions", () => {
  assert.deepEqual(compareAskingPrice(2_000, 9_000, 10_000, 12_000), { differencePct: -80, band: "below", position: 2 });
  assert.deepEqual(compareAskingPrice(20_000, 9_000, 10_000, 12_000), { differencePct: 100, band: "above", position: 98 });
  assert.equal(compareAskingPrice(1_000, 10, 0, 20), null);
  assert.equal(compareAskingPrice(1_000, 100, 50, 20), null);
  assert.equal(compareAskingPrice(Infinity, 9_000, 10_000, 12_000), null);
  assert.deepEqual(compareAskingPrice(9_500, 10_000, 10_000, 10_000), { differencePct: -5, band: "below", position: 20 });
});
