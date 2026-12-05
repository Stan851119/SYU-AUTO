import { test } from "node:test";
import assert from "node:assert/strict";
import { batteryInputsFromColumns, emptyBatteryInputs, electricFuel, parseEvBattery } from "../supabase/functions/_shared/ev-battery.ts";
import { parseGuestListing } from "../supabase/functions/guest-listing/intake.ts";

const now = new Date("2026-12-05T12:00:00Z");
const battery = { capacityKwh:"77,5", healthPct:"91.2",healthTestDate:"2026-11-02",healthMethod:"service_report",warrantyUntil:"2027-07-12" };
const fixture = { make:"Test",model:"Synthetic only",year:2022,mileage:30000,price:20000,fuel:electricFuel,gearbox:"Автоматична",body:"Хечбек",city:"Бургас",details:"",contactPhone:"+12025550144",publicPhoneConsent:true,emissionClass:"",co2:null };

test("battery details are optional and normalized without defaults", () => {
  const { columns } = parseEvBattery(electricFuel, battery, now);
  assert.deepEqual(columns, { battery_capacity_kwh:77.5,battery_health_pct:91.2,battery_health_measured_on:"2026-11-02",battery_health_method:"service_report",battery_warranty_until:"2027-07-12" });
  assert.deepEqual(batteryInputsFromColumns(columns), { ...battery, capacityKwh:"77.5" });
  const unknown = parseEvBattery(electricFuel, undefined, now);
  assert.deepEqual(batteryInputsFromColumns(unknown.columns), emptyBatteryInputs);
  assert.equal(parseEvBattery(electricFuel, {capacityKwh:64.5}, now).columns.battery_health_pct,null);
});

test("reported SoH requires a real date and recognized test method", () => {
  for (const change of [{healthPct:101},{healthPct:""},{healthMethod:"unknown"},{healthTestDate:"2026-12-06"},{healthTestDate:"2026-11-31"},{healthTestDate:""},{healthMethod:""}]) {
    assert.ok(parseEvBattery(electricFuel,{...battery,...change},now).error);
  }
  for(const change of [{capacityKwh:301},{capacityKwh:"12.33"},{capacityKwh:"0x32"},{warrantyUntil:"2027-02-29"}]) {
    assert.ok(parseEvBattery(electricFuel,{...battery,...change},now).error);
  }
});

test("intake ignores all battery data on combustion listings and preserves EV details", () => {
  const electric = parseGuestListing({...fixture,battery},2026);
  assert.equal(electric.battery_health_pct,91.2);
  assert.equal(electric.emission_class,"Нулеви емисии");
  assert.equal(parseGuestListing({...fixture,battery:{healthPct:98}},2026),null);
  const fuel = parseGuestListing({...fixture,fuel:"Бензин",battery},2026);
  assert.equal(fuel.battery_capacity_kwh,null);
  assert.equal(fuel.battery_health_method,null);
});
