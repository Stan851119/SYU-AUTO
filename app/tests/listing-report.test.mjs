import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptsReportChallenge, listingReport, maxBodyBytes, parseReport,
} from "../supabase/functions/listing-report/handler.ts";

const origin = "https://mmcauto.bg";
const listingId = "92fe9d16-0b47-4668-9547-1c77385749e6";
const fields = { listingId, reason: "scam" };
const fixtureUrl = "https://example.test/functions/v1/listing-report";
const receipt = () => ({ success: true, challenge_ts: new Date().toISOString(), hostname: "mmcauto.bg", action: "listing_report" });
function request(body = JSON.stringify(fields), options = {}) {
  const { headers, ...other } = options;
  return new Request(fixtureUrl, {
    method: "POST", body,
    headers: { origin, "content-type": "application/json", "x-turnstile-token": "fixture", ...headers },
    ...other,
  });
}
function fixture(changes = {}) {
  const calls = [];
  const backend = {
    async verify(token) { calls.push(["verify", token]); return receipt(); },
    async submit(id, reason) { calls.push(["submit", id, reason]); return "accepted"; },
    ...changes,
  };
  return { calls, handle: listingReport(() => backend) };
}

test("all reasons and only the two expected fields are accepted", () => {
  for (const reason of ["scam", "wrong_info", "sold"]) {
    assert.deepEqual(parseReport({ listingId: listingId.toUpperCase(), reason }), { listingId, reason });
  }
  for (const extra of [{ email: "private@example.test" }, { reporterId: listingId }, { status: "dismissed" }, { message: "x" }]) {
    assert.equal(parseReport({ ...fields, ...extra }), null);
  }
  for (const value of [null, [], { ...fields, listingId: "demo-1" }, { ...fields, reason: ["scam"] }, { ...fields, reason: "other" }]) {
    assert.equal(parseReport(value), null);
  }
});

test("Turnstile receipts are restricted to the report action, exact hostname and fresh timestamps", () => {
  assert.ok(acceptsReportChallenge(receipt(), origin));
  assert.equal(acceptsReportChallenge(receipt(), "https://www.mmcauto.bg"), false);
  assert.equal(acceptsReportChallenge(receipt(), "https://example.test"), false);
  assert.equal(acceptsReportChallenge({ ...receipt(), action: "guest_listing" }, origin), false);
  assert.equal(acceptsReportChallenge({ ...receipt(), success: false }, origin), false);
  assert.equal(acceptsReportChallenge({ ...receipt(), challenge_ts: new Date(Date.now() - 301_000).toISOString() }, origin), false);
  assert.equal(acceptsReportChallenge({ ...receipt(), challenge_ts: new Date(Date.now() + 31_000).toISOString() }, origin), false);
});

test("preflight succeeds only for allowlisted origins; no verifier or persistence runs", async () => {
  const { handle, calls } = fixture();
  const preflight = await handle(request(null, { method: "OPTIONS" }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "POST, OPTIONS");
  const denied = await handle(request(null, { method: "OPTIONS", headers: { origin: "https://other.invalid" } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.equal((await handle(request(null, { method: "GET" }))).status, 405);
  assert.deepEqual(calls, []);
});

test("missing challenge, unsupported content, malformed JSON and private extras fail before verification", async () => {
  const { handle, calls } = fixture();
  assert.equal((await handle(request(undefined, { headers: { "x-turnstile-token": "" } }))).status, 400);
  assert.equal((await handle(request(undefined, { headers: { "x-turnstile-token": "x".repeat(2049) } }))).status, 400);
  assert.equal((await handle(request(undefined, { headers: { "content-type": "text/plain" } }))).status, 415);
  assert.equal((await handle(request("{"))).status, 400);
  assert.equal((await handle(request(JSON.stringify({ ...fields, reporter: "private" })))).status, 400);
  assert.deepEqual(calls, []);
});

test("request bodies are bounded both with and without a trustworthy size header", async () => {
  const { handle, calls } = fixture();
  assert.equal((await handle(request(undefined, { headers: { "content-length": String(maxBodyBytes + 1) } }))).status, 413);
  for (const headers of [{}, { "content-length": "10" }]) {
    const source = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(maxBodyBytes + 1)); controller.close(); },
    });
    assert.equal((await handle(request(source, { duplex: "half", headers }))).status, 413);
  }
  assert.deepEqual(calls, []);
});

test("a failed, replayed or wrong-action CAPTCHA cannot submit a report", async () => {
  for (const result of [{ success: false, "error-codes": ["timeout-or-duplicate"] }, { ...receipt(), action: "guest_listing" }]) {
    const { handle, calls } = fixture({ async verify() { return result; } });
    assert.equal((await handle(request())).status, 400);
    assert.deepEqual(calls, []);
  }
});

test("accepted request persists only listing and reason, and returns no user or report identifier", async () => {
  const { handle, calls } = fixture();
  const response = await handle(request());
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "accepted" });
  assert.deepEqual(calls, [["verify", "fixture"], ["submit", listingId, "scam"]]);
});

test("unavailable, inactive and rate-limited backend results stay generic", async () => {
  assert.equal((await listingReport(() => null)(request())).status, 503);
  assert.equal((await fixture({ async submit() { return "inactive"; } }).handle(request())).status, 404);
  assert.equal((await fixture({ async submit() { return "limited"; } }).handle(request())).status, 429);
  const failure = await fixture({ async submit() { throw new Error("backend-data-private"); } }).handle(request());
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /backend-data-private/);
});
