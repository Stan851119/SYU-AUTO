import { test } from "node:test";
import assert from "node:assert/strict";
import { guestListingEndpoint } from "../lib/guest-listing-endpoint.ts";
test("staging slug is isolated to the dedicated staging project", () => {
  const staging = "https://qsnhgnkcqgvgwxghuibi.supabase.co";
  const production = "https://example.supabase.co";
  assert.equal(guestListingEndpoint(staging + "/", "guest-listing-staging"), staging + "/functions/v1/guest-listing-staging");
  assert.throws(() => guestListingEndpoint(production, "guest-listing-staging"));
  assert.throws(() => guestListingEndpoint(production, "evil"));
  assert.equal(guestListingEndpoint(production), production + "/functions/v1/guest-listing");
});
