import { createClient } from "@supabase/supabase-js";
import { daysBefore, valuationRules, type Comparable, type MarketDataProvider } from "./valuation";

export const mmcListingsProvider: MarketDataProvider = {
  async loadComparables(input, asOf) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) throw new Error("Market data source not configured");
    // Deliberately anonymous: public RLS and the active status filter both apply.
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    });
    const query = client.from("car_listings")
      .select("id,seller_id,make,model,year,mileage_km,price_eur,fuel,gearbox,status,created_at,updated_at")
      .eq("status", "active")
      .ilike("make", input.make).ilike("model", input.model)
      .eq("fuel", input.fuel).eq("gearbox", input.gearbox)
      .gte("year", input.year - valuationRules.yearDifference).lte("year", input.year + valuationRules.yearDifference)
      .gte("mileage_km", Math.max(0, input.mileage - valuationRules.mileageDifference))
      .lte("mileage_km", input.mileage + valuationRules.mileageDifference)
      .gte("created_at", daysBefore(asOf, valuationRules.maxListingAgeDays).toISOString())
      .gte("updated_at", daysBefore(asOf, valuationRules.maxUpdateAgeDays).toISOString())
      .lte("updated_at", asOf.toISOString())
      .order("updated_at", { ascending: false }).order("id").limit(valuationRules.maxFetchedRows);
    if (input.excludeListingId) query.neq("id", input.excludeListingId);
    const { data, error } = await query.abortSignal(AbortSignal.timeout(5_000));
    if (error || !data) throw new Error("Market data source unavailable");
    return { source: "mmc_active_listings", priceBasis: "asking_prices", asOf: asOf.toISOString(), rows: data as Comparable[] };
  },
};
