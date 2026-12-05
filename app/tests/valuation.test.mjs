import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateCar, parseValuationInput } from "../lib/valuation.ts";

const asOf = "2026-12-05T12:00:00.000Z";
const now = new Date(asOf);
const listingId = "00000000-0000-4000-8000-000000000001";
const input = { make: "Toyota", model: "Corolla", year: 2020, mileage: 90_000, fuel: "Хибрид", gearbox: "Автоматична", exterior: "normal" };
const prices = [12500, 13500, 15000, 16000, 17500, 18500];
function listing(index, change = {}) {
  return {
    id: index === 0 ? listingId : `test-${index}`, seller_id: `test-seller-${index % 3}`,
    make: "toyota", model: "COROLLA", year: 2020, mileage_km: 90_000 + 900 * index,
    price_eur: prices[index] ?? 15000, fuel: "Хибрид", gearbox: "Автоматична",
    status: "active", created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-04T10:00:00Z",
    ...change,
  };
}
const six = () => prices.map((_, i) => listing(i));
const valuation = (rows, overrides = {}) => estimateCar({ ...input, ...overrides }, {
  source: "mmc_active_listings", priceBasis: "asking_prices", asOf, rows,
});
const assertNoMoney = result => {
  for (const key of ["estimatedPrice", "lowPrice", "highPrice", "recommendedAskingPrice"]) assert.ok(!(key in result));
};

test("computes ordered, observed percentiles and a separate asking-price recommendation", () => {
  assert.deepEqual(valuation(six()), {
    status: "estimated", schemaVersion: 1, methodologyVersion: "near-comparables-v1",
    source: "mmc_active_listings", priceBasis: "asking_prices", asOf, sampleSize: 6, currency: "EUR",
    estimatedPrice: 15500, lowPrice: 13875, highPrice: 17125, recommendedAskingPrice: 14625,
  });
  assert.equal(valuation(six().reverse()).estimatedPrice, 15500);
  assert.equal(valuation(six().map(row => ({ ...row, price_eur: row.price_eur + 0.6 }))).estimatedPrice, 15501);
});

test("rejects out-of-band, stale, future, duplicate, non-active and misclassified rows", () => {
  const noise = [
    listing(10, { id: listingId, price_eur: 999999, updated_at: "2026-11-02T10:00:00Z" }),
    listing(11, { seller_id: "test-seller-0", mileage_km: 90_000, price_eur: 999999, updated_at: "2026-11-02T10:00:00Z" }),
    listing(12, { status: "draft" }), listing(13, { status: "pending" }), listing(14, { status: "archived" }),
    listing(15, { created_at: "2025-11-01" }), listing(16, { updated_at: "2026-06-01" }),
    listing(17, { updated_at: "2026-12-06" }), listing(18, { created_at: "invalid" }),
    listing(19, { fuel: "Дизел" }), listing(20, { gearbox: "Ръчна" }), listing(21, { year: 2023 }),
    listing(22, { mileage_km: 130_001 }), listing(23, { price_eur: 0 }), listing(24, { model: "Yaris" }),
    listing(25, { price_eur: NaN }), listing(26, { seller_id: "" }),
  ];
  assert.deepEqual(valuation([...six(), ...noise]), valuation(six()));
});

test("excludes the current listing and suppresses prices when the evidence is insufficient", () => {
  const result = valuation(six(), { excludeListingId: listingId });
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.sampleSize, 5);
  assertNoMoney(result);
  assertNoMoney(valuation([]));
});

test("caps the contribution of a seller and requires three independent sellers", () => {
  const rows = [...six().map((row, i) => ({ ...row, seller_id: `seller-${i % 2}` })),
    listing(6, { seller_id: "seller-0" })];
  const result = valuation(rows);
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.sampleSize, 6);
  assertNoMoney(result);
});

test("does not invent condition corrections or show a quote for disclosed damage", () => {
  assert.deepEqual(valuation(six(), { exterior: "scratches" }), valuation(six()));
  assertNoMoney(valuation(six(), { exterior: "dents" }));
  assert.equal(valuation(six(), { exterior: "damage" }).status, "unsupported_condition");
});

test("validates request shape, disallows wildcard syntax, and accepts actual mileage zero", () => {
  assert.equal(parseValuationInput({ ...input, make: " Toyota ", mileage: 0 }, now).mileage, 0);
  assert.equal(parseValuationInput({ ...input, excludeListingId: listingId.toUpperCase() }, now).excludeListingId, listingId);
  assert.equal(parseValuationInput({ ...input, make: "Mércedes", model: "C-HR 1.8" }, now).model, "C-HR 1.8");
  for (const invalid of [null, [], { ...input, model: "*" }, { ...input, model: "%" }, { ...input, model: "a_b" },
    { ...input, mileage: "12" }, { ...input, fuel: "Other" }, { ...input, year: 2028 },
    { ...input, mileage: -1 }, { ...input, excludeListingId: "no" }]) {
    assert.equal(parseValuationInput(invalid, now), null);
  }
});
