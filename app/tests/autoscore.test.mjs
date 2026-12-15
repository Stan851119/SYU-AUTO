import test from "node:test";
import assert from "node:assert/strict";
import { calculateAutoScore, priceLevel } from "../lib/autoscore.ts";
const now = Date.parse("2026-12-11T12:00:00Z");
const input = { make: "Tesla", model: "Model 3", year: 2019, mileage: 100000, fuel: "Електрически", gearbox: "Автоматична" };
const rows = [18000,19000,20000,21000,22000].map((price,i) => ({ id: String(i), make: input.make, model: input.model, year: input.year, mileage_km: input.mileage, fuel: input.fuel, gearbox: input.gearbox, price_eur: price, updated_at: new Date(now).toISOString() }));
test("observed quartiles and median; no invented price", () => { const s = calculateAutoScore(input, rows, now); assert.deepEqual([s.low,s.mid,s.high,s.count,s.confidence], [19000,20000,21000,5,"limited"]); assert.equal(priceLevel(18000,s),"Под диапазона"); assert.equal(priceLevel(20000,s),"В диапазона"); assert.equal(priceLevel(22000,s),"Над диапазона"); });
test("missing or insufficient data fails closed", () => { assert.equal(calculateAutoScore(input, [], now),null); assert.equal(calculateAutoScore(input, rows.slice(0,4), now),null); });
test("self, duplicates, stale, future, mismatched and invalid samples excluded", () => {
  for (const patch of [{id:"0"}, {id:"new",price_eur:18000}, {updated_at:"2020-01-01"}, {updated_at:"2027-01-01"}, {fuel:"Дизел"}, {gearbox:"Ръчна"}, {model:"Model Y"}, {year:2023}, {mileage_km:200000}, {price_eur:NaN}]) {
    assert.equal(calculateAutoScore(input,[...rows.slice(0,4),{...rows[4],...patch}],now),null);
  }
  assert.equal(calculateAutoScore({...input,excludeId:"1"},rows,now),null);
});
test("wide price dispersion fails closed", () => { assert.equal(calculateAutoScore(input,rows.map((r,i)=>({...r,price_eur:[1000,2000,10000,30000,50000][i]})),now),null); });
test("invalid inputs rejected", () => { assert.equal(calculateAutoScore({...input,mileage:-1},rows,now),null); assert.equal(calculateAutoScore({...input,make:""},rows,now),null); });
test("malformed provider rows are ignored, never used to invent a price", () => {
  for (const bad of [null, {}, {...rows[4], make:null}, {...rows[4], updated_at:42}, {...rows[4], id:42}, {...rows[4], price_eur:"22000"}]) {
    assert.equal(calculateAutoScore(input,[...rows.slice(0,4),bad],now),null);
    assert.equal(calculateAutoScore(input,[...rows,bad],now).mid,20000);
  }
  assert.equal(calculateAutoScore(input,rows,NaN),null);
});
