import { test } from "node:test";
import assert from "node:assert/strict";
import { guestIntake, InvalidGuestPhoto } from "../supabase/functions/guest-listing/handler.ts";
import { boundedMultipart } from "../supabase/functions/guest-listing/intake.ts";
import { makeGuestSaleAccess } from "../supabase/functions/_shared/guest-sale-token.ts";

const origin = "https://mmcauto.bg";
const listingId = "00000000-0000-4000-8000-000000000001";
const ownerId = "00000000-0000-4000-8000-000000000002";
const access = await makeGuestSaleAccess("local-test-only-secret-aaaaaaaaaaaaa", ownerId);
const token = await access.issue(listingId);
const version = "2026-12-05T13:30:01.123456+00:00";
const newVersion = "2026-12-05T13:35:12.123456+00:00";
const path = i => `${ownerId}/${listingId}/00000000-0000-4000-8000-00000000000${i}.jpg`;
const snapshot = {
  status: "active", updated_at: version, price_eur: 20000, details: "Стартово описание",
  photo_paths: [path(3), path(4)], contact_phone: "+359871234567", contact_email: "private@example.test",
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "fixture.jpg", { type: "image/jpeg" });

function setup({ state = snapshot, allowed = true, save = async () => newVersion, write = async () => {} } = {}) {
  const calls = [];
  const handler = guestIntake(() => ({
    ownerId,
    async verifySaleToken(submitted) { return await access.verify(submitted); },
    async validateOwner() { return true; },
    async claimQuota(contact) { calls.push(["quota", contact]); return allowed; },
    async writePhoto(pathname, blob) { calls.push(["photo_write", pathname]); return await write(blob); },
    async removePhotos(paths) { if (paths.length) calls.push(["photo_remove", paths]); },
    async markListingSold(id) { calls.push(["sold", id]); },
    edit: {
      async load(id) { calls.push(["read", id]); return state; },
      async update(id, old, next) { calls.push(["update", id, old, next]); return await save(); },
      async photo(pathname) { calls.push(["photo_read", pathname]); return jpeg(); },
    },
  }));
  return { handler, calls };
}
function read(action = "read", data = { token }, method = "POST") {
  return new Request("https://dummy.test/functions/v1/guest-listing", {
    method, headers: { origin, "x-guest-action": action, "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
}
function put(changes = {}, photos = [], accessToken = token) {
  const form = new FormData();
  form.set("listing", JSON.stringify({ price: 18000, description: "След преглед", keep: [0], version, ...changes }));
  photos.forEach(photo => form.append("photo", photo));
  return new Request("https://dummy.test/functions/v1/guest-listing", {
    method: "PUT", headers: { origin, "x-guest-edit-token": accessToken }, body: form,
  });
}

test("private read only exposes editable fields after HMAC verification", async () => {
  const { handler, calls } = setup();
  const response = await handler(read());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "active", version, price: 20000, description: snapshot.details, photoCount: 2 });
  const tampered = token.slice(0, -1) + (token.endsWith("0") ? "1" : "0");
  assert.equal((await handler(read("read", { token: tampered }))).status, 400);
  assert.equal((await handler(put({}, [], tampered))).status, 400);
  assert.deepEqual(calls, [["read", listingId]]);
});

test("photo preview only returns a version-bound JPEG, not its storage path", async () => {
  const { handler, calls } = setup();
  const response = await handler(read("photo", { token, version, index: 0 }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Content-Type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([255, 216, 255]));
  assert.equal((await handler(read("photo", { token, version: newVersion, index: 0 }))).status, 409);
  assert.equal((await handler(read("photo", { token, version, index: 3 }))).status, 404);
  assert.equal(calls.filter(([op]) => op === "photo_read").length, 1);
});

test("edit retains selected photos, stages new ones, and only writes safe fields plus pending status", async () => {
  const { handler, calls } = setup();
  const response = await handler(put({ contact_phone: "ignored", status: "active", seller_id: "ignored" }, [jpeg()]));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "pending", version: newVersion, photoCount: 2 });
  assert.deepEqual(calls.map(([op]) => op), ["read", "quota", "photo_write", "update", "photo_remove"]);
  const newPath = calls[2][1];
  assert.ok(newPath.startsWith(`${ownerId}/${listingId}/`));
  assert.deepEqual(calls[3], ["update", listingId, snapshot, {
    price_eur: 18000, details: "След преглед", photo_paths: [path(3), newPath], status: "pending",
  }]);
  assert.deepEqual(calls[4], ["photo_remove", [path(4)]]);
});

test("no write for unchanged, a sold listing, stale edit, malformed data or no quota", async () => {
  for (const [options, request, status] of [
    [{}, put({ price: 20000, description: snapshot.details, keep: [0, 1] }), 200],
    [{ state: null }, put(), 404],
    [{}, put({ version: newVersion }), 409],
    [{}, put({ price: 0 }), 400],
    [{}, put({ keep: [0, 0] }), 400],
    [{}, put({ keep: [3] }), 400],
    [{ allowed: false }, put({}, [jpeg()]), 429],
  ]) {
    const { handler, calls } = setup(options);
    assert.equal((await handler(request)).status, status);
    assert.ok(!calls.some(([op]) => op === "update" || op === "photo_write" || op === "photo_remove"));
  }
});

test("conflict removes only staged photos; uncertain update or photo failure preserves existing pictures", async () => {
  const race = setup({ save: async () => null });
  assert.equal((await race.handler(put({}, [jpeg()]))).status, 409);
  assert.deepEqual(race.calls.at(-1), ["photo_remove", [race.calls[2][1]]]);
  assert.notEqual(race.calls[2][1], path(4));
  const unknown = setup({ save: async () => { throw new Error("transport timeout"); } });
  assert.equal((await unknown.handler(put({}, [jpeg()]))).status, 502);
  assert.ok(!unknown.calls.some(([op]) => op === "photo_remove"));
  const rejected = setup({ write: async () => { throw new InvalidGuestPhoto(); } });
  assert.equal((await rejected.handler(put({}, [jpeg()]))).status, 400);
  assert.deepEqual(rejected.calls.at(-1), ["photo_remove", [rejected.calls[2][1]]]);
  assert.ok(!rejected.calls.some(([op]) => op === "update"));
});

test("the existing sale PATCH still accepts the same private link", async () => {
  const { handler, calls } = setup();
  const response = await handler(read("read", { token }, "PATCH"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "archived" });
  assert.deepEqual(calls, [["sold", listingId]]);
});

test("slow multipart input is cancelled without reading an endless body", async () => {
  let cancelled = false;
  const source = new ReadableStream({ cancel() { cancelled = true; } });
  const request = new Request("https://dummy.test", { method: "PUT", duplex: "half", body: source,
    headers: { "content-type": "multipart/form-data; boundary=a" } });
  assert.equal(await boundedMultipart(request, 5), null);
  assert.equal(cancelled, true);
});

test("private EV edit updates only reported battery details and requeues the ad", async () => {
  const state = { ...snapshot, fuel: "Електрически", battery_capacity_kwh: 61 };
  const existing = setup({ state });
  const result = await existing.handler(read());
  assert.equal((await result.json()).battery.capacityKwh,"61");
  const invalid = await existing.handler(put({battery:{healthPct:75}}));
  assert.equal(invalid.status, 400);
  const valid = await existing.handler(put({battery:{capacityKwh:62}}));
  assert.equal(valid.status, 200);
  const update = existing.calls.find(([operation]) => operation === "update").at(-1);
  assert.equal(update.battery_capacity_kwh,62);
  assert.equal(update.battery_health_pct,null);
  assert.equal(update.status,"pending");
});
