import { randomUUID } from "node:crypto";
import type { ValuationInput, ValuationResult } from "./valuation";

const host = "https://automarketatlas.com";
const minSample = 10;
const minRecentSample = 3;
const maxWindowDays = 90;
const msPerDay = 86_400_000;
const atlasFuel: Record<ValuationInput["fuel"], string> = {
  Бензин: "gasoline", Дизел: "diesel", Хибрид: "hybrid", Електрически: "electric",
};
const atlasTransmission: Record<ValuationInput["gearbox"], string> = {
  Ръчна: "manual", Автоматична: "automatic",
};
const normalize = (text: string) => text.trim().normalize("NFC").toLowerCase();
const object = (data: unknown): Record<string, unknown> | null =>
  data !== null && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
const numeric = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const count = (v: unknown, min: number): v is number => numeric(v) && Number.isSafeInteger(v) && v >= min;
const money = (v: unknown): v is number => numeric(v) && v >= 1 && v <= 10_000_000;
const date = (v: unknown) => typeof v === "string" ? Date.parse(v) : NaN;

type AtlasRequest = {
  country: "BG"; make: string; model: string; year: number; mileage_km: number; fuel: string; transmission: string;
};

function isFreshStandardSample(data: Record<string, unknown>, now: Date): boolean {
  const snapshot = date(data.as_of);
  const observations = object(data.observations);
  const from = date(observations?.from);
  const through = date(observations?.through);
  const current = now.getTime();
  return data.country === "BG" && data.currency === "EUR"
    && count(data.snapshot_id, 1)
    && data.uses_full_listing_set === true
    && count(data.sample_size, minSample) && count(data.recent_sample_size, minRecentSample)
    && data.recent_sample_size <= data.sample_size
    && snapshot >= current - 7 * msPerDay && snapshot <= current
    && from >= snapshot - maxWindowDays * msPerDay && from <= through
    && through >= snapshot - 30 * msPerDay && through <= snapshot
    && Array.isArray(data.sources) && data.sources.length > 0
    && data.sources.every(s => typeof s === "string" && s.trim() && !/demo|sandbox|synthetic/i.test(s));
}

function convertAtlasEstimate(raw: unknown, query: AtlasRequest, now: Date): ValuationResult | null {
  const data = object(raw);
  if (!data || !isFreshStandardSample(data, now)) return null;
  const vehicle = object(data.vehicle);
  const filters = object(data.filters);
  const mileage = object(filters?.mileage_km);
  const range = object(data.range);
  const billing = object(data.billing);
  if (typeof vehicle?.make !== "string" || normalize(vehicle.make) !== normalize(query.make)
      || typeof vehicle.model !== "string" || normalize(vehicle.model) !== normalize(query.model)
      || vehicle.year !== query.year || data.match_level !== "make_model_year"
      || data.valuation_eligible !== true
      || data.result_type !== "asking_price_valuation"
      || data.price_basis !== "used_vehicle_asking_price"
      || !count(data.window_days, 1) || data.window_days > maxWindowDays
      || typeof data.method_version !== "string" || !data.method_version.trim() || /demo|sandbox|synthetic/i.test(data.method_version)
      || filters?.fuel !== query.fuel || filters.transmission !== query.transmission
      || !count(mileage?.from, 0) || !count(mileage?.through, 0) || mileage.from > query.mileage_km
      || mileage.through < query.mileage_km || query.mileage_km - mileage.from > 40_000 || mileage.through - query.mileage_km > 40_000
      || billing?.charged_cents !== 0 || billing.currency !== "USD" || typeof billing.mode !== "string"
      || !billing.mode.trim() || /trial|guest|sandbox|demo|synthetic/i.test(billing.mode)
      || !money(range?.p25) || !money(data.median) || !money(range?.p75)
      || range.p25 > data.median || data.median > range.p75) return null;
  const estimatedPrice = Math.round(data.median);
  return {
    status: "estimated", schemaVersion: 1, methodologyVersion: "atlas-standard-v1",
    source: "automarket_atlas", priceBasis: "asking_prices", asOf: new Date(date(data.as_of)).toISOString(),
    sampleSize: data.sample_size as number, currency: "EUR", estimatedPrice,
    lowPrice: Math.round(range.p25), highPrice: Math.round(range.p75),
    // Atlas supplies a median and quartiles, not a separate asking-price recommendation.
    recommendedAskingPrice: estimatedPrice,
  };
}

export async function estimateWithAtlas(
  input: ValuationInput,
  now: Date,
  dependencies = { apiKey: process.env.AUTOMARKET_ATLAS_API_KEY, enabled: process.env.AUTOMARKET_ATLAS_ENABLED === "true", fetch },
): Promise<ValuationResult | null> {
  const apiKey = dependencies.apiKey?.trim();
  if (!dependencies.enabled || !apiKey || input.excludeListingId || input.mileage > 800_000
      || input.exterior === "dents" || input.exterior === "damage") return null;
  const query: AtlasRequest = {
    country: "BG", make: input.make, model: input.model, year: input.year,
    mileage_km: input.mileage, fuel: atlasFuel[input.fuel], transmission: atlasTransmission[input.gearbox],
  };
  if (!query.fuel || !query.transmission) return null;
  const params = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]));
  const options = { signal: AbortSignal.timeout(4_000), redirect: "error", cache: "no-store" } as const;

  try {
    const coverage = await dependencies.fetch(`${host}/v1/market/availability?${params}`, options);
    if (!coverage.ok) return null;
    const available = object(await coverage.json());
    if (!available || available.status !== "valuation_available" || available.charged_cents !== 0
        || !isFreshStandardSample(available, now)) return null;
    const response = await dependencies.fetch(`${host}/v1/market/valuation`, {
      ...options, method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(), "Max-Charge-Cents": "0",
      },
      body: JSON.stringify(query),
    });
    if (!response.ok) return null;
    const received = object(await response.json());
    if (!received || received.snapshot_id !== available.snapshot_id) return null;
    return convertAtlasEstimate(received, query, now);
  } catch {
    // No retry, guest request, charge, synthetic fallback, or upstream status is returned to the user.
    return null;
  }
}
