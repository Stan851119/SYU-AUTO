import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsChallenge, boundedMultipart, isGuestServiceOwner, maxBodyBytes, parseGuestListing } from "../supabase/functions/guest-listing/intake.ts";
import { guestIntake, InvalidGuestPhoto } from "../supabase/functions/guest-listing/handler.ts";

import { makeGuestSaleAccess, parseGuestSaleToken } from "../supabase/functions/_shared/guest-sale-token.ts";

const origin = "https://mmcauto.bg";
const receipt = () => ({ success: true, challenge_ts: new Date().toISOString(), hostname: "mmcauto.bg", action: "guest_listing" });
const ownerId = "00000000-0000-4000-8000-000000000001";
const saleAccess = makeGuestSaleAccess("deterministic-test-secret-with-extra-characters", ownerId);
const input = { make: " Toyota ", model: "Corolla", year: 2020, mileage: 0, price: 18000, city: "Бургас",
  details: "", fuel: "Хибрид", gearbox: "Автоматична", body: "Седан", co2: null, emissionClass: "Euro 6",
  contactPhone: "087 123 4567", publicPhoneConsent: true };
const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "test.jpg", { type: "image/jpeg" });
function request(data = input, files = [], opts = {}) {
  const form = new FormData();
  form.set("listing", JSON.stringify(data));
  for (const file of files) form.append("photo", file);
  const headers = { origin, "x-turnstile-token": "fixture-token", ...opts.headers };
  return new Request("https://example.test/functions/v1/guest-listing", { method: "POST", body: form, ...opts, headers });
}
function fixture(changes = {}) {
  const calls = [];
  const backend = {
    ownerId,
    async verify(token) { calls.push(["verify", token]); return receipt(); },
    async validateOwner() { calls.push(["owner"]); return true; },
    async claimQuota(phone) { calls.push(["quota", phone]); return true; },
    async writePhoto(path, file) { calls.push(["photo", path, file]); },
    async removePhotos(paths) { calls.push(["remove", paths]); },
    async insertPending(row) { calls.push(["insert", row]); },
    async issueSaleToken(id) { return (await saleAccess).issue(id); },
    async verifySaleToken(token) { return (await saleAccess).verify(token); },
    async markListingSold(id) { calls.push(["archived", id]); },
    ...changes,
  };
  return { calls, handler: guestIntake(() => backend) };
}

test("guest validation accepts zero mileage and Bulgarian phone normalization, and maps emissions", () => {
  const fields = parseGuestListing(input);
  assert.equal(fields.make, "Toyota");
  assert.equal(fields.mileage_km, 0);
  assert.equal(fields.contact_phone, "+359871234567");
  const ev = parseGuestListing({ ...input, fuel: "Електрически", emissionClass: "Euro 5", co2: 100 });
  assert.equal(ev.emission_class, "Нулеви емисии");
  assert.equal(ev.co2_g_km, 0);
});

test("rejects incomplete or unsupported values including missing explicit public phone consent", () => {
  for (const change of [{ publicPhoneConsent: false }, { contactPhone: "" }, { contactPhone: "https://example.org" },
    { mileage: -1 }, { price: 0 }, { year: "2020" }, { gearbox: "unknown" }, { co2: "0" },
    { emissionClass: "Нулеви емисии" }, { make: " " }, { details: "x".repeat(5001) }]) {
    assert.equal(parseGuestListing({ ...input, ...change }), null);
  }
  assert.equal(parseGuestListing(null), null);
});

test("guest challenge accepts only a fresh receipt for the exact authorized website and action", () => {
  assert.equal(acceptsChallenge(receipt(), origin), true);
  assert.equal(acceptsChallenge(receipt(), "https://www.mmcauto.bg"), false);
  assert.equal(acceptsChallenge({ ...receipt(), action: "login" }, origin), false);
  assert.equal(acceptsChallenge({ ...receipt(), success: false }, origin), false);
  assert.equal(acceptsChallenge({ ...receipt(), challenge_ts: new Date(Date.now() - 301_000).toISOString() }, origin), false);
});

test("streamed body is bounded regardless of Content-Length", async () => {
  const source = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(maxBodyBytes + 1)); controller.close(); } });
  const result = await boundedMultipart(new Request("https://example.test", { method: "POST", duplex: "half", body: source,
    headers: { "content-type": "multipart/form-data; boundary=a", "content-length": "10" } }));
  assert.equal(result, null);
});

test("confirmed intake writes photos under the new ID and only inserts one pending listing", async () => {
  const { handler, calls } = fixture();
  const response = await handler(request({ ...input, status: "active", id: "unused", seller_id: "unused", photo_paths: ["unused"] }, [photo()]));
  assert.equal(response.status, 201);
  const { id, status, saleToken } = await response.json();
  assert.equal(parseGuestSaleToken(saleToken)?.id, id);
  assert.equal(status, "pending");
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.deepEqual(calls.map(([name]) => name), ["verify", "owner", "quota", "photo", "insert"]);
  const row = calls.at(-1)[1];
  assert.equal(row.id, id);
  assert.equal(row.seller_id, ownerId);
  assert.equal(row.status, "pending");
  assert.deepEqual(row.photo_paths, [calls.at(-2)[1]]);
  assert.ok(calls.at(-2)[1].startsWith(`${ownerId}/${id}/`));
});

test("no photo or listing writes occur for disabled, untrusted, unverified, blocked, or invalid jobs", async () => {
  assert.equal((await guestIntake(() => null)(request())).status, 503);
  const blocked = fixture();
  assert.equal((await blocked.handler(request(input, [], { headers: { origin: "https://untrusted.invalid" } }))).status, 403);
  const badChallenge = fixture({ async verify() { return { success: false }; } });
  assert.equal((await badChallenge.handler(request(input, [photo()]))).status, 400);
  const fakePhoto = fixture();
  assert.equal((await fakePhoto.handler(request(input, [new File(["x"], "x.txt", { type: "text/plain" })]))).status, 400);
  const wrongOwner = fixture({ async validateOwner() { return false; } });
  assert.equal((await wrongOwner.handler(request(input, [photo()]))).status, 503);
  const quota = fixture({ async claimQuota() { return false; } });
  assert.equal((await quota.handler(request(input, [photo()]))).status, 429);
  for (const attempt of [blocked, badChallenge, fakePhoto, wrongOwner, quota]) {
    assert.ok(!attempt.calls.some(([label]) => label === "photo" || label === "insert"));
  }
});

test("photo rejection prevents insertion; uncertain insertion has a reference and does not delete attached photos", async () => {
  const invalidPhoto = fixture({ async writePhoto() { throw new InvalidGuestPhoto(); } });
  assert.equal((await invalidPhoto.handler(request(input, [photo()]))).status, 400);
  assert.equal(invalidPhoto.calls.at(-1)[0], "remove");
  const uncertain = fixture({ async insertPending() { throw new Error("transport timeout"); } });
  const response = await uncertain.handler(request(input, [photo()]));
  assert.equal(response.status, 502);
  const result = await response.json();
  assert.ok(result.id);
  assert.ok(!("status" in result));
  assert.ok(!uncertain.calls.some(([label]) => label === "remove"));
});

test("only the unconfirmed, long-banned service identity can own guest listings", () => {
  const identity = { id: ownerId, role: "authenticated", email: "guest-listings@mmcauto.invalid", banned_until: "2036-12-01T00:00:00Z", app_metadata: {} };
  const now = Date.parse("2026-12-05T00:00:00Z");
  assert.equal(isGuestServiceOwner(identity, ownerId, now), true);
  for (const change of [
    { id: "another" }, { email: "seller@example.test" }, { banned_until: null },
    { banned_until: "2026-12-04T00:00:00Z" }, { banned_until: "bad" }, { app_metadata: { role: "admin" } },
    { role: "service_role" }, { is_anonymous: true }, { last_sign_in_at: new Date(now).toISOString() },
    { confirmed_at: new Date(now).toISOString() }, { email_confirmed_at: new Date(now).toISOString() },
    { phone_confirmed_at: new Date(now).toISOString() }, { phone: "+359871234567" }
  ]) assert.equal(isGuestServiceOwner({ ...identity, ...change }, ownerId, now), false);
  assert.equal(isGuestServiceOwner(null, ownerId, now), false);
});


test("guest can provide email alone or both contacts, with consent for each", async () => {
  const emailOnly = { ...input, contactPhone: "", publicPhoneConsent: false,
    contactEmail: "Seller+cars@EXAMPLE.test", publicEmailConsent: true };
  const backend = fixture();
  const response = await backend.handler(request(emailOnly));
  assert.equal(response.status, 201);
  assert.deepEqual(backend.calls.find(([key]) => key === "quota"), ["quota", "email:seller+cars@example.test"]);
  const row = backend.calls.find(([key]) => key === "insert")[1];
  assert.equal(row.contact_email, "Seller+cars@example.test");
  assert.equal(row.contact_phone, null);
  assert.equal(row.status, "pending");
  assert.equal(parseGuestListing({ ...emailOnly, publicEmailConsent: false }), null);
  assert.equal(parseGuestListing({ ...emailOnly, contactEmail: "" }), null);
  const both = parseGuestListing({ ...input, contactEmail: "seller@example.test", publicEmailConsent: true });
  assert.equal(both.contact_phone, "+359871234567");
  assert.equal(both.contact_email, "seller@example.test");
  assert.equal(parseGuestListing({ ...input, contactEmail: "seller@example.test" }), null);
});

test("rejects malformed or header-injecting seller email in intake and outbound link", async () => {
  const { sellerEmailHref } = await import("../supabase/functions/_shared/contact-email.ts");
  for (const contactEmail of ["fake@example.test?bcc=evil@example.test",
    "fake@example.test\r\nBcc: other@example.test", "abc@example.test,def@example.test",
    "test%0A@example.test", "foo..bar@example.test", "a@-example.test", "a@no-domain"]) {
    assert.equal(parseGuestListing({ ...input, contactEmail, publicEmailConsent: true }), null);
    assert.equal(sellerEmailHref(contactEmail), null);
  }
  assert.equal(sellerEmailHref("Seller+cars@EXAMPLE.test"), "mailto:Seller+cars@example.test");
});

function saleRequest(body, options = {}) {
  const { headers = {}, ...rest } = options;
  return new Request("https://example.test/functions/v1/guest-listing", {
    method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body),
    ...rest, headers: { origin, "content-type": "application/json", ...headers },
  });
}

test("sale link is issued only on creation and changes only its own listing", async () => {
  const { handler, calls } = fixture();
  const created = await handler(request(input));
  const { id, saleToken } = await created.json();
  assert.equal(created.headers.get("cache-control"), "no-store");
  assert.equal(parseGuestSaleToken(saleToken)?.id, id);
  const success = await handler(saleRequest({ token: saleToken }));
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { status: "archived" });
  assert.deepEqual(calls.at(-1), ["archived", id]);
  const repeat = await handler(saleRequest({ token: saleToken }));
  assert.equal(repeat.status, 200);
});

test("rejects modified, foreign, and oversized sale requests before any writes", async () => {
  const { handler, calls } = fixture();
  const id = "21a02186-5879-4bf7-b6ec-b39473abbda9";
  const token = await (await saleAccess).issue(id);
  const changedToken = token.replace(id, ownerId);
  const wrongOwner = await makeGuestSaleAccess("deterministic-test-secret-with-extra-characters", id);
  const requests = [
    [saleRequest({ token: changedToken }), 400],
    [saleRequest({ token: await wrongOwner.issue(id) }), 400],
    [saleRequest({ id, token }), 400],
    [saleRequest({ token: token + "a" }), 400],
    [saleRequest({ token }, { headers: { origin: "https://example.test" } }), 403],
    [saleRequest(JSON.stringify({ token }) + " ".repeat(512)), 400],
    [saleRequest({ token }, { headers: { "content-type": "text/plain" } }), 400],
    [new Request("https://example.test/functions/v1/guest-listing#" + token, { headers: { origin } }), 405],
  ];
  for (const [req, status] of requests) assert.equal((await handler(req)).status, status);
  assert.deepEqual(calls, []);
});

test("a failed submission and a failed archive never claim success or disclose a token", async () => {
  const id = "21a02186-5879-4bf7-b6ec-b39473abbda9";
  const token = await (await saleAccess).issue(id);
  const current = fixture({ async insertPending() { throw new Error("offline"); }, async markListingSold() { throw new Error("offline"); } });
  const uncertain = await current.handler(request(input));
  assert.equal(uncertain.status, 502);
  assert.equal(Object.hasOwn(await uncertain.json(), "saleToken"), false);
  const failed = await current.handler(saleRequest({ token }));
  assert.equal(failed.status, 503);
  assert.equal(Object.hasOwn(await failed.json(), "saleToken"), false);
});

test("sale request fails closed when configured service owner is no longer safe", async () => {
  const id = "21a02186-5879-4bf7-b6ec-b39473abbda9";
  const token = await (await saleAccess).issue(id);
  const current = fixture({ async validateOwner() { return false; } });
  assert.equal((await current.handler(saleRequest({ token }))).status, 503);
  assert.ok(!current.calls.some(([label]) => label === "archived"));
});

test("incomplete sale and upload streams are cancelled on deadline", async () => {
  const { readGuestSaleToken } = await import("../supabase/functions/_shared/guest-sale-token.ts");
  function incomplete(contentType) {
    let cancelled = false;
    const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([123])); }, cancel() { cancelled = true; } });
    return { request: new Request("https://example.test", { method:"POST", headers:{"content-type":contentType}, body, duplex:"half" }), cancelled:() => cancelled };
  }
  const sale = incomplete("application/json");
  assert.equal(await readGuestSaleToken(sale.request,10),null);
  assert.equal(sale.cancelled(),true);
  const upload = incomplete("multipart/form-data; boundary=fixture");
  assert.equal(await boundedMultipart(upload.request,10),null);
  assert.equal(upload.cancelled(),true);
});

test("guest lifecycle through pending, approval, revised pending and archived (in-memory backend)", async () => {
  let row, revision = 0;
  const version = () => new Date(Date.UTC(2026,11,15,12,0,revision++)).toISOString();
  const storage = new Map();
  const { handler } = fixture({
    async writePhoto(path, file) { storage.set(path,file); },
    async removePhotos(paths) { for (const path of paths) storage.delete(path); },
    async insertPending(next) { row = {...next, updated_at:version()}; },
    async markListingSold(id) { if (row.id === id) row = {...row,status:"archived",updated_at:version()}; },
    edit: {
      async load(id) { return row?.id === id && row.status !== "archived" ? {...row} : null; },
      async update(id, old, next) {
        if (row.id !== id || row.updated_at !== old.updated_at || row.status !== old.status) return null;
        row = {...row,...next,updated_at:version()}; return row.updated_at;
      },
      async photo(path) { return storage.get(path) ?? null; },
    }
  });
  // This simulates the version guard used by the moderator; database/RLS must be tested separately.
  function moderate(reviewedVersion) {
    if (row.status !== "pending" || row.updated_at !== reviewedVersion) return false;
    row = {...row,status:"active",updated_at:version()}; return true;
  }
  const visible = () => row.status === "active";
  const created = await handler(request(input,[photo()]));
  assert.equal(created.status,201);
  const {id,saleToken} = await created.json();
  assert.equal(row.id,id); assert.equal(storage.size,1); assert.equal(visible(),false);
  assert.equal(moderate(row.updated_at),true); assert.equal(visible(),true);
  const oldVersion = row.updated_at;
  const form = new FormData();
  form.set("listing",JSON.stringify({price:17000,description:"Updated fixture",version:oldVersion,keep:[]}));
  form.append("photo",photo());
  const edited = await handler(new Request("https://example.test/functions/v1/guest-listing",{
    method:"PUT", headers:{origin,"x-guest-edit-token":saleToken},body:form
  }));
  assert.equal(edited.status,200); assert.equal(row.status,"pending"); assert.equal(visible(),false);
  assert.equal(row.price_eur,17000); assert.equal(storage.size,1);
  assert.equal(moderate(oldVersion),false);
  assert.equal(moderate(row.updated_at),true); assert.equal(visible(),true);
  assert.equal((await handler(saleRequest({token:saleToken}))).status,200);
  assert.equal(row.status,"archived"); assert.equal(visible(),false); assert.equal(storage.size,1);
  assert.equal((await handler(saleRequest({token:saleToken}))).status,200);
});
