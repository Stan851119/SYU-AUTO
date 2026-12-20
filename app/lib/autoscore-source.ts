import { marketplace } from "./marketplace";
import { calculateAutoScore, validInput, MAX_AGE_DAYS, type AutoScoreInput, type MarketComparable } from "./autoscore";

// Read-only provider boundary. Future licensed Bulgarian feeds must normalize to
// MarketComparable and be assessed for freshness, coverage and duplicate vehicles.
export async function fetchAutoScore(input: AutoScoreInput) {
  if (!validInput(input)) return null;
  if (!marketplace) throw new Error("Market data unavailable");
  const now = Date.now();
  const literal = (value: string) => value.trim().replace(/[\\%_*]/g, c => "\\" + c);
  let query = marketplace.from("car_listings")
    .select("id,make,model,year,mileage_km,price_eur,fuel,gearbox,updated_at")
    .eq("status", "active")
    .ilike("make", literal(input.make)).ilike("model", literal(input.model))
    .eq("fuel", input.fuel).eq("gearbox", input.gearbox)
    .gte("year", input.year - 2).lte("year", input.year + 2)
    .gte("mileage_km", Math.max(0,input.mileage - 40000)).lte("mileage_km", input.mileage + 40000)
    .gte("updated_at", new Date(now - MAX_AGE_DAYS * 86400000).toISOString())
    .lte("updated_at", new Date(now).toISOString());
  if (input.excludeId) query = query.neq("id", input.excludeId);
  const { data, error } = await query.order("updated_at", { ascending: false }).limit(200)
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw new Error("Market data unavailable");
  return calculateAutoScore(input, (data || []) as MarketComparable[], now);
}
