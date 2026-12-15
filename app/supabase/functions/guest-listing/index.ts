import { createClient } from "npm:@supabase/supabase-js@2.117.2";
import { makeGuestSaleAccess } from "../_shared/guest-sale-token.ts";
import { sanitizePhoto } from "../_shared/photo.ts";
import type { GuestEditSnapshot } from "./edit.ts";
import { guestIntake, InvalidGuestPhoto } from "./handler.ts";
import { isGuestServiceOwner, isUuid, photoMime, trustedOrigins } from "./intake.ts";

const verifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const bucket = "car-photos";

// The existing dedicated staging project must never accept production site origins.
if (Deno.env.get("SUPABASE_URL") === "https://qsnhgnkcqgvgwxghuibi.supabase.co") {
  trustedOrigins.clear();
  trustedOrigins.add("https://syu-auto-git-fix-autoscore-guest-qa-20261215-stan851119.vercel.app");
}

Deno.serve(guestIntake(() => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const ownerId = Deno.env.get("GUEST_LISTING_OWNER_ID")?.toLowerCase();
  const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
  const quotaSecret = Deno.env.get("GUEST_LISTING_RATE_SECRET");
  if (Deno.env.get("GUEST_LISTINGS_ENABLED") !== "true" || !url || !key || !ownerId ||
      !isUuid(ownerId) || !turnstileSecret || !quotaSecret || quotaSecret.length < 32) return null;
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8_000) }) },
  });
  const access = () => makeGuestSaleAccess(quotaSecret, ownerId);
  return {
    ownerId,
    async issueSaleToken(id) { return await (await access()).issue(id); },
    async verifySaleToken(token) { return await (await access()).verify(token); },
    async markListingSold(id) {
      const { error } = await admin.from("car_listings").update({ status: "archived" })
        .eq("id", id).eq("seller_id", ownerId).in("status", ["pending", "active"]);
      if (error) throw error;
    },
    edit: {
      async load(id) {
        const { data, error } = await admin.from("car_listings")
          .select("status,updated_at,price_eur,details,photo_paths,contact_phone,contact_email,fuel,battery_capacity_kwh,battery_health_pct,battery_health_measured_on,battery_health_method,battery_warranty_until")
          .eq("id", id).eq("seller_id", ownerId).in("status", ["pending", "active"]).maybeSingle();
        if (error) throw error;
        return data as GuestEditSnapshot | null;
      },
      async update(id, snapshot, next) {
        const { data, error } = await admin.from("car_listings").update(next)
          .eq("id", id).eq("seller_id", ownerId).eq("status", snapshot.status)
          .eq("updated_at", snapshot.updated_at).select("updated_at").maybeSingle();
        if (error) throw error;
        return data?.updated_at ?? null;
      },
      async photo(path) {
        const { data, error } = await admin.storage.from(bucket).download(path);
        if (error) return null;
        return data;
      },
    },
    async verify(token) {
      const response = await fetch(verifyUrl, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
        body: new URLSearchParams({ secret: turnstileSecret, response: token }),
      });
      if (!response.ok) throw new Error("Cannot verify challenge");
      return await response.json();
    },
    async validateOwner() {
      const { data: { user }, error } = await admin.auth.admin.getUserById(ownerId);
      return !error && isGuestServiceOwner(user, ownerId);
    },
    async claimQuota(contact) {
      const utf8 = new TextEncoder();
      const hmac = await crypto.subtle.importKey("raw", utf8.encode(quotaSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const digest = new Uint8Array(await crypto.subtle.sign("HMAC", hmac, utf8.encode(contact.startsWith("email:") ? `guest-email-v1:${contact.slice(6)}` : `guest-phone-v1:${contact}`)));
      const phone_hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
      const { data, error } = await admin.rpc("claim_guest_listing_quota", { phone_hash });
      if (error) throw new Error("Guest quota unavailable");
      return data === true;
    },
    async writePhoto(path, file) {
      let sanitized: Uint8Array<ArrayBuffer>;
      try { sanitized = new Uint8Array(await sanitizePhoto(new Uint8Array(await file.arrayBuffer()), photoMime)); }
      catch { throw new InvalidGuestPhoto(); }
      const { error } = await admin.storage.from(bucket).upload(path, sanitized, { contentType: photoMime, upsert: false });
      if (error) throw error;
    },
    async removePhotos(paths) {
      if (paths.length) await admin.storage.from(bucket).remove(paths);
    },
    async insertPending(listing) {
      const { error } = await admin.from("car_listings").insert(listing);
      if (error) throw error;
    },
  };
}));
