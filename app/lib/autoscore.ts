// AutoScore uses asking prices, not confirmed transaction prices.
export type AutoScoreInput = { make: string; model: string; year: number; mileage: number; fuel: string; gearbox: string; excludeId?: string };
export type MarketComparable = { id: string; make: string; model: string; year: number; mileage_km: number; price_eur: number; fuel: string; gearbox: string; updated_at: string };
export type AutoScore = { low: number; mid: number; high: number; count: number; confidence: "limited" | "moderate"; source: "MMC AUTO"; asOf: string };
export const MIN_MATCHES = 5;
export const MAX_AGE_DAYS = 90;
const norm = (v: string) => v.trim().toLocaleLowerCase("bg");
export function validInput(x: AutoScoreInput) {
  return [x.make, x.model, x.fuel, x.gearbox].every(v => typeof v === "string" && v.trim().length > 0 && v.length <= 100) &&
    Number.isInteger(x.year) && x.year >= 1980 && x.year <= new Date().getFullYear() + 1 &&
    Number.isInteger(x.mileage) && x.mileage >= 0 && x.mileage <= 1_000_000;
}
export function calculateAutoScore(input: AutoScoreInput, rows: MarketComparable[], now = Date.now()): AutoScore | null {
  if (!validInput(input) || !Array.isArray(rows) || !Number.isFinite(now) || Math.abs(now) > 8.64e15) return null;
  const seen = new Set<string>();
  const prices: number[] = [];
  for (const row of rows) {
    // A malformed provider record must not crash or contribute a price.
    if (!row || typeof row.id !== "string" || typeof row.updated_at !== "string" ||
        ![row.make, row.model, row.fuel, row.gearbox].every(v => typeof v === "string")) continue;
    const updated = Date.parse(row.updated_at);
    if (!row.id || row.id === input.excludeId || !Number.isFinite(updated) || updated > now || now - updated > MAX_AGE_DAYS * 86400000 ||
      norm(row.make) !== norm(input.make) || norm(row.model) !== norm(input.model) ||
      norm(row.fuel) !== norm(input.fuel) || norm(row.gearbox) !== norm(input.gearbox) ||
      !Number.isInteger(row.year) || Math.abs(row.year - input.year) > 2 ||
      !Number.isInteger(row.mileage_km) || row.mileage_km < 0 || Math.abs(row.mileage_km - input.mileage) > 40000 ||
      !Number.isFinite(row.price_eur) || row.price_eur < 100 || row.price_eur > 10000000) continue;
    // Conservative duplicate suppression, even across separate listing IDs.
    const fingerprint = [row.year, row.mileage_km, row.price_eur].join(":");
    if (seen.has(row.id) || seen.has(fingerprint)) continue;
    seen.add(row.id); seen.add(fingerprint); prices.push(row.price_eur);
  }
  if (prices.length < MIN_MATCHES) return null;
  prices.sort((a,b) => a-b);
  const quantile = (p: number) => {
    const i = (prices.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return prices[lo] + (prices[hi] - prices[lo]) * (i - lo);
  };
  const low = Math.round(quantile(.25)), mid = Math.round(quantile(.5)), high = Math.round(quantile(.75));
  if ((high - low) / mid > .6) return null;
  return { low, mid, high, count: prices.length, confidence: prices.length >= 15 && (high-low)/mid <= .25 ? "moderate" : "limited", source: "MMC AUTO", asOf: new Date(now).toISOString() };
}
export function priceLevel(price: number, score: AutoScore) {
  return price < score.low ? "Под диапазона" : price > score.high ? "Над диапазона" : "В диапазона";
}
