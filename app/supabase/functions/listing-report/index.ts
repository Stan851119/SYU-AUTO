import { createClient } from "npm:@supabase/supabase-js@2.117.2";
import { listingReport } from "./handler.ts";

const verifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

Deno.serve(listingReport(() => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!url || !key || !secret) return null;
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8_000) }) },
  });
  return {
    async verify(token) {
      const response = await fetch(verifyUrl, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
        // The visitor's IP/session is not passed, persisted, or logged by this handler.
        body: new URLSearchParams({ secret, response: token }),
      });
      if (!response.ok) throw new Error("Cannot verify challenge");
      return await response.json();
    },
    async submit(listingId, reason) {
      const { data, error } = await admin.rpc("file_listing_report", { target_listing: listingId, report_reason: reason });
      if (error || (data !== "accepted" && data !== "inactive" && data !== "limited")) {
        throw new Error("Report submission unavailable");
      }
      return data;
    },
  };
}));
