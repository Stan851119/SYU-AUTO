export const valuationFuels = ["Бензин", "Дизел", "Хибрид", "Електрически"] as const;
export const valuationGearboxes = ["Ръчна", "Автоматична"] as const;
export const valuationExteriors = ["excellent", "normal", "scratches", "dents", "damage"] as const;

export type Exterior = typeof valuationExteriors[number];
export type ValuationInput = {
  make: string;
  model: string;
  year: number;
  mileage: number;
  fuel: typeof valuationFuels[number];
  gearbox: typeof valuationGearboxes[number];
  exterior: Exterior;
  excludeListingId?: string;
};

export const valuationRules = {
  minComparables: 6,
  minSellers: 3,
  yearDifference: 2,
  mileageDifference: 40_000,
  maxListingAgeDays: 180,
  maxUpdateAgeDays: 90,
  maxFetchedRows: 200,
  maxPerSeller: 3,
} as const;

export type Comparable = {
  id: string;
  seller_id: string;
  make: string;
  model: string;
  year: number;
  mileage_km: number;
  price_eur: number;
  fuel: string;
  gearbox: string;
  status: string;
  created_at: string;
  updated_at: string;
};

export type MarketSnapshot = {
  source: "mmc_active_listings";
  priceBasis: "asking_prices";
  asOf: string;
  rows: readonly Comparable[];
};

// Licensed adapters can be implemented here once data rights and schema are verified.
export type MarketDataProvider = {
  loadComparables(input: ValuationInput, asOf: Date): Promise<MarketSnapshot>;
};

const schemaVersion = 1 as const;
const methodologyVersion = "near-comparables-v1" as const;

export type ValuationResult = {
  schemaVersion: typeof schemaVersion;
  methodologyVersion: typeof methodologyVersion | "atlas-standard-v1";
  source: MarketSnapshot["source"] | "automarket_atlas";
  priceBasis: MarketSnapshot["priceBasis"];
  asOf: string;
  sampleSize: number;
  currency: "EUR";
} & (
  | { status: "estimated"; estimatedPrice: number; lowPrice: number; highPrice: number; recommendedAskingPrice: number }
  | { status: "insufficient_data" | "unsupported_condition" }
);

const supportedExteriors = new Set<Exterior>(["excellent", "normal", "scratches"]);
export const isValuableCondition = (exterior: Exterior) => supportedExteriors.has(exterior);
const normalize = (s: string) => s.trim().normalize("NFC").toLocaleLowerCase("bg");
const label = (v: unknown, max: number) => typeof v === "string" &&
  v.trim().length <= max && /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .+/&()'’\-]*$/u.test(v.trim())
  ? v.trim().normalize("NFC") : null;

function isOption<const T extends readonly string[]>(value: unknown, options: T): value is T[number] {
  return typeof value === "string" && options.some(option => option === value);
}

function integerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseValuationInput(value: unknown, now = new Date()): ValuationInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const make = label(row.make, 60);
  const model = label(row.model, 80);
  const { year, mileage, fuel, gearbox, exterior, excludeListingId } = row;
  if (!make || !model || !integerBetween(year, 1980, now.getUTCFullYear() + 1) ||
      !integerBetween(mileage, 0, 1_000_000) || !isOption(fuel, valuationFuels) ||
      !isOption(gearbox, valuationGearboxes) || !isOption(exterior, valuationExteriors) ||
      (excludeListingId !== undefined && (typeof excludeListingId !== "string" ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(excludeListingId)))) return null;
  return { make, model, year, mileage, fuel, gearbox, exterior, excludeListingId: typeof excludeListingId === "string" ? excludeListingId.toLowerCase() : undefined };
}

export const daysBefore = (date: Date, days: number) => new Date(date.getTime() - days * 86_400_000);
const validTime = (value: string, start: number, end: number) => {
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms >= start && ms <= end;
};

function percentile(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

export function estimateCar(input: ValuationInput, snapshot: MarketSnapshot): ValuationResult {
  const ts = new Date(snapshot.asOf);
  const newerThan = daysBefore(ts, valuationRules.maxUpdateAgeDays).getTime();
  const createdAfter = daysBefore(ts, valuationRules.maxListingAgeDays).getTime();
  const base = {
    schemaVersion, methodologyVersion, source: snapshot.source,
    priceBasis: snapshot.priceBasis, asOf: snapshot.asOf, currency: "EUR" as const,
  };
  if (!isValuableCondition(input.exterior)) return { ...base, status: "unsupported_condition", sampleSize: 0 };

  const matching = snapshot.rows.filter(car =>
    car.status === "active" && Boolean(car.id && car.seller_id) && car.id !== input.excludeListingId &&
    normalize(car.make) === normalize(input.make) && normalize(car.model) === normalize(input.model) &&
    car.fuel === input.fuel && car.gearbox === input.gearbox &&
    integerBetween(car.year, input.year - valuationRules.yearDifference, input.year + valuationRules.yearDifference) &&
    integerBetween(car.mileage_km, Math.max(0, input.mileage - valuationRules.mileageDifference), input.mileage + valuationRules.mileageDifference) &&
    Number.isFinite(car.price_eur) && car.price_eur >= 1 && car.price_eur <= 10_000_000 &&
    validTime(car.created_at, createdAfter, ts.getTime()) &&
    validTime(car.updated_at, newerThan, ts.getTime())
  ).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at) || a.id.localeCompare(b.id));

  const sellers = new Map<string, number>();
  const ids = new Set<string>();
  const fingerprints = new Set<string>();
  const prices: number[] = [];
  for (const car of matching) {
    // Conservatively count matching mileage/year from one seller once, even when re-listed at a new price.
    const fingerprint = JSON.stringify([car.seller_id, car.year, car.mileage_km]);
    const sellerCount = sellers.get(car.seller_id) ?? 0;
    if (ids.has(car.id) || fingerprints.has(fingerprint) || sellerCount >= valuationRules.maxPerSeller) continue;
    ids.add(car.id);
    fingerprints.add(fingerprint);
    sellers.set(car.seller_id, sellerCount + 1);
    prices.push(car.price_eur);
  }
  const sampleSize = prices.length;
  if (sampleSize < valuationRules.minComparables || sellers.size < valuationRules.minSellers) {
    return { ...base, status: "insufficient_data", sampleSize };
  }

  prices.sort((a, b) => a - b);
  return {
    ...base, status: "estimated", sampleSize,
    estimatedPrice: Math.round(percentile(prices, 0.5)),
    lowPrice: Math.round(percentile(prices, 0.25)),
    highPrice: Math.round(percentile(prices, 0.75)),
    recommendedAskingPrice: Math.round(percentile(prices, 0.35)),
  };
}
