import { marketplace } from "./marketplace";
import { calculateAutoScore, validInput, MAX_AGE_DAYS, type AutoScoreInput, type MarketComparable } from "./autoscore";

// Read-only provider boundary. Future licensed Bulgarian feeds must normalize to
// MarketComparable and be assessed for freshness, coverage and duplicate vehicles.
export async function fetchAutoScore(input: AutoScoreInput) {
  if (!marketplace || !validInput(input)) return null;
  const literal = (value: string) => value.trim().replace(/[\\%_*]/g, c => "\\" + c);
  const { data, error } = await marketplace.from("car_listings")
    .select("id,make,model,year,mileage_km,price_eur,fuel,gearbox,updated_at")
    .eq("status", "active")
    .ilike("make", literal(input.make)).ilike("model", literal(input.model))
    .eq("fuel", input.fuel).eq("gearbox", input.gearbox)
    .gte("year", input.year - 2).lte("year", input.year + 2)
    .gte("mileage_km", Math.max(0,input.mileage - 40000)).lte("mileage_km", input.mileage + 40000)
    .gte("updated_at", new Date(Date.now() - MAX_AGE_DAYS * 86400000).toISOString())
    .order("updated_at", { ascending: false }).limit(200);
  if (error) throw new Error("Market data unavailable");
  return calculateAutoScore(input, (data || []) as MarketComparable[]);
}
