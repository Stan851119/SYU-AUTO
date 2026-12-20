const filterKeys = [
  "make", "model", "min", "max", "fuel", "city", "body", "year", "yearMax",
  "mileageMin", "mileageMax", "originCity", "radiusKm", "gearbox", "emissionClass",
] as const;

export type SearchFilters = Record<typeof filterKeys[number], string> & { vehicles?: { make:string; model:string }[] };
export const SAVED_SEARCHES_STORAGE_KEY = "mmcauto.saved-searches.v1";
export const MAX_SAVED_SEARCHES = 10;
const MAX_STORED_LENGTH = 32_000;

const numericBounds = {
  min: [0, 10000000],
  max: [0, 10000000],
  year: [1950, 2030],
  yearMax: [1950, 2030],
  mileageMin: [0, 3000000],
  mileageMax: [0, 3000000],
} as const;

const options = {
  fuel: ["Бензин", "Дизел", "Хибрид", "Електрически"],
  body: ["Хечбек", "Седан", "Комби", "SUV / Джип", "Купе", "Кабрио", "Бусове"],
  radiusKm: ["25", "50", "100", "200", "300", "500"],
  gearbox: ["Ръчна", "Автоматична"],
  emissionClass: ["Euro 1", "Euro 2", "Euro 3", "Euro 4", "Euro 5", "Euro 6", "Нулеви емисии"],
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeSearchFilters(value: unknown): SearchFilters | null {
  if (!isRecord(value)) return null;
  const filters = {} as SearchFilters;
  for (const key of filterKeys) {
    const raw = Object.prototype.hasOwnProperty.call(value, key) ? value[key] : "";
    if (typeof raw !== "string" || raw.length > 80 || /[\u0000-\u001f\u007f]/.test(raw)) return null;
    const field = raw.trim();
    if (field && key in numericBounds) {
      const [min, max] = numericBounds[key as keyof typeof numericBounds];
      const number = Number(field);
      if (!/^\d+$/.test(field) || !Number.isSafeInteger(number) || number < min || number > max) return null;
      filters[key] = String(number);
    } else {
      if (field && key in options && !(options[key as keyof typeof options] as readonly string[]).includes(field)) return null;
      filters[key] = field;
    }
  }
  if (value.vehicles !== undefined) {
    if (!Array.isArray(value.vehicles) || value.vehicles.length > 30) return null;
    for (const pair of value.vehicles) {
      if (!isRecord(pair) || typeof pair.make !== "string" || typeof pair.model !== "string" ||
          !pair.make.trim() || pair.make.length > 80 || pair.model.length > 80 ||
          /[\u0000-\u001f\u007f]/.test(pair.make + pair.model)) return null;
      (filters.vehicles ??= []).push({make:pair.make.trim(),model:pair.model.trim()});
    }
  }
  // Coordinates use object keys; don't allow inherited names through local storage.
  if ((filters.originCity && Object.prototype.hasOwnProperty.call(Object.prototype, filters.originCity)) ||
      (filters.radiusKm && !filters.originCity)) return null;
  for (const [low, high] of [["min", "max"], ["year", "yearMax"], ["mileageMin", "mileageMax"]] as const) {
    if (filters[low] && filters[high] && Number(filters[low]) > Number(filters[high])) return null;
  }
  return filters;
}

function hasCriteria(filters: SearchFilters): boolean {
  return !!filters.vehicles?.length || filterKeys.some((key) => Boolean(filters[key]));
}

export function searchFilterKey(filters: SearchFilters): string {
  return JSON.stringify(filters.vehicles || []) + JSON.stringify(filterKeys.map((key) => key === "model" ? filters[key].toLocaleLowerCase("bg") : filters[key]));
}

export function readSavedSearches(raw: string | null): SearchFilters[] {
  if (!raw || raw.length > MAX_STORED_LENGTH) return [];
  try {
    const stored: unknown = JSON.parse(raw);
    if (!isRecord(stored) || stored.version !== 1 || !Array.isArray(stored.searches)) return [];
    const result: SearchFilters[] = [];
    const seen = new Set<string>();
    for (const value of stored.searches) {
      const filters = normalizeSearchFilters(value);
      if (!filters || !hasCriteria(filters)) continue;
      const key = searchFilterKey(filters);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(filters);
      if (result.length >= MAX_SAVED_SEARCHES) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function encodeSavedSearches(searches: SearchFilters[]): string {
  return JSON.stringify({ version: 1, searches });
}

export function addSavedSearch(searches: SearchFilters[], value: unknown):
  { status: "saved"; searches: SearchFilters[] } | { status: "invalid" | "empty" | "duplicate" | "limit" } {
  const criteria = normalizeSearchFilters(value);
  if (!criteria) return { status: "invalid" };
  if (!hasCriteria(criteria)) return { status: "empty" };
  const key = searchFilterKey(criteria);
  if (searches.some((search) => searchFilterKey(search) === key)) return { status: "duplicate" };
  if (encodeSavedSearches([criteria,...searches]).length > MAX_STORED_LENGTH || searches.length >= MAX_SAVED_SEARCHES) return { status: "limit" };
  return { status: "saved", searches: [criteria, ...searches] };
}

export function removeSavedSearch(searches: SearchFilters[], filters: SearchFilters): SearchFilters[] {
  const key = searchFilterKey(filters);
  return searches.filter((search) => searchFilterKey(search) !== key);
}

const bgNumber = new Intl.NumberFormat("bg-BG");
const formatNumber = (value: string) => bgNumber.format(Number(value));

export function describeSavedSearch(filters: SearchFilters): { title: string; details: string } {
  const range = (low: string, high: string, unit = "", format = formatNumber) => {
    if (low && high) return `${format(low)} – ${format(high)}${unit}`;
    return low ? `от ${format(low)}${unit}` : high ? `до ${format(high)}${unit}` : "";
  };
  const years = range(filters.year, filters.yearMax, "", (year) => year);
  const nearby = filters.originCity ? (filters.radiusKm ? `до ${filters.radiusKm} км от ${filters.originCity}` : `отправен град: ${filters.originCity}`) : "";
  return {
    title: filters.vehicles?.map(v=>[v.make,v.model].filter(Boolean).join(" ")).join(", ") || [filters.make, filters.model].filter(Boolean).join(" ") || "Всички марки",
    details: [
      filters.fuel, filters.body, filters.gearbox, filters.emissionClass, filters.city, nearby,
      range(filters.min, filters.max, " €"), years ? `${years} г.` : "",
      range(filters.mileageMin, filters.mileageMax, " км пробег"),
    ].filter(Boolean).join(" · "),
  };
}
