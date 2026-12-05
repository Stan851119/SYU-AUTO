import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateWithAtlas } from "../lib/valuation-atlas.ts";

const now = new Date("2026-12-05T16:30:00Z");
const input = { make: "Toyota", model: "Corolla", year: 2020, mileage: 95000, fuel: "Хибрид", gearbox: "Автоматична", exterior: "normal" };
const evidence = {
  country: "BG", currency: "EUR", snapshot_id: 19, as_of: "2026-12-05T03:45:06.664775+00:00",
  sample_size: 12, recent_sample_size: 9, observations: { from: "2026-09-17T00:00:00Z", through: "2026-12-03T00:00:00Z" },
  sources: ["fixture-listing-source"], uses_full_listing_set: true,
};
const coverage = { ...evidence, status: "valuation_available", charged_cents: 0 };
const estimate = {
  ...evidence, data_fixture: true, valuation_eligible: true, result_type: "asking_price_valuation", price_basis: "used_vehicle_asking_price",
  method_version: "fixture-method", match_level: "make_model_year", vehicle: { make: "Toyota", model: "Corolla", year: 2020 },
  window_days: 90, median: 15500, range: { p25: 13825, p75: 17900 },
  filters: { mileage_km: { from: 65000, through: 125000 }, fuel: "hybrid", transmission: "automatic" },
  billing: { charged_cents: 0, currency: "USD", mode: "signup_reward", signup_valuations_remaining: 3 },
};
function setup(results, options = {}) {
  const calls = [];
  const deps = { enabled: true, apiKey: "test-placeholder", ...options, fetch: async (url, opts) => {
    calls.push({ url: new URL(url), opts });
    const data = results.shift();
    if (data instanceof Error) throw data;
    if (typeof data === "number") return new Response(null, { status: data });
    assert.ok(data, "Unexpected extra provider request");
    return Response.json(data);
  } };
  return { calls, evaluate: (values = input) => estimateWithAtlas(values, now, deps) };
}

test("does not call Atlas when off, unconfigured, or requesting a detail/damaged/out-of-scope valuation", async () => {
  for (const [options, values] of [
    [{ enabled: false }, input], [{ apiKey: undefined }, input], [{ apiKey: " " }, input],
    [{}, { ...input, excludeListingId: "listing" }], [{}, { ...input, mileage: 900_000 }], [{}, { ...input, exterior: "damage" }],
  ]) {
    const { evaluate, calls } = setup([], options);
    assert.equal(await evaluate(values), null);
    assert.deepEqual(calls, []);
  }
});

test("checks exact coverage then makes only an authenticated zero-charge request with the same filters", async () => {
  const { calls, evaluate } = setup([coverage, estimate]);
  const result = await evaluate();
  assert.equal(result.source, "automarket_atlas");
  assert.equal(result.estimatedPrice, 15500);
  assert.equal(result.lowPrice, 13825);
  assert.equal(result.highPrice, 17900);
  assert.equal(result.recommendedAskingPrice, result.estimatedPrice);
  const [check, billable] = calls;
  assert.equal(check.url.origin, "https://automarketatlas.com");
  assert.equal(check.url.pathname, "/v1/market/availability");
  assert.equal(billable.url.origin, check.url.origin);
  assert.equal(billable.url.pathname, "/v1/market/valuation");
  assert.deepEqual(JSON.parse(billable.opts.body), { country: "BG", make: "Toyota", model: "Corolla", year: 2020, mileage_km: 95000, fuel: "hybrid", transmission: "automatic" });
  for (const [key, val] of Object.entries(JSON.parse(billable.opts.body))) assert.equal(check.url.searchParams.get(key), String(val));
  assert.equal(check.opts.headers, undefined);
  assert.equal(billable.opts.method, "POST");
  assert.equal(billable.opts.headers.Authorization, "Bearer test-placeholder");
  assert.equal(billable.opts.headers["Max-Charge-Cents"], "0");
  assert.match(billable.opts.headers["Idempotency-Key"], /^[0-9a-f-]{36}$/);
  assert.equal(billable.opts.signal, check.opts.signal);
  assert.equal(billable.opts.redirect, "error");
});

test("skips a valuation call on no-data, wrong, low-sample, stale or partial coverage", async () => {
  for (const invalid of [404, 429, { ...coverage, status: "observations_only" }, { ...coverage, currency: "USD" },
    { ...coverage, country: "DE" }, { ...coverage, sample_size: 8 }, { ...coverage, recent_sample_size: 1 },
    { ...coverage, as_of: "2026-11-15" }, { ...coverage, uses_full_listing_set: false }]) {
    const { evaluate, calls } = setup([invalid]);
    assert.equal(await evaluate(), null);
    assert.equal(calls.length, 1);
  }
});

test("rejects unverified, mismatched, synthetic, malformed or charged final prices without retrying", async () => {
  for (const invalid of [402, 429, new Error("offline"), { ...estimate, snapshot_id: 2 },
    { ...estimate, price_basis: "synthetic_asking_price" }, { ...estimate, result_type: "observations_only" },
    { ...estimate, valuation_eligible: false }, { ...estimate, median: 10 },
    { ...estimate, vehicle: { ...estimate.vehicle, model: "Corolla Hatch" } },
    { ...estimate, filters: { ...estimate.filters, mileage_km: null } },
    { ...estimate, filters: { ...estimate.filters, mileage_km: { from: 0, through: 200000 } } },
    { ...estimate, filters: { ...estimate.filters, fuel: "gasoline" } },
    { ...estimate, filters: { ...estimate.filters, transmission: "manual" } },
    { ...estimate, billing: { ...estimate.billing, charged_cents: 3 } },
    { ...estimate, billing: { ...estimate.billing, mode: "sandbox" } },
    { ...estimate, billing: { ...estimate.billing, mode: "guest_trial" } },
  ]) {
    const { evaluate, calls } = setup([coverage, invalid]);
    assert.equal(await evaluate(), null);
    assert.equal(calls.length, 2);
  }
});
