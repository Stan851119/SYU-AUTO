export const electricFuel = "Електрически";

export const batteryMethods = {
  diagnostic: "Диагностика (OBD)",
  service_report: "Протокол от сервиз",
  vehicle_display: "От показанията на автомобила",
  independent_test: "Независим тест на батерията",
} as const;

export type BatteryMethod = keyof typeof batteryMethods;
export type BatteryColumns = {
  battery_capacity_kwh: number | null;
  battery_health_pct: number | null;
  battery_health_measured_on: string | null;
  battery_health_method: BatteryMethod | null;
  battery_warranty_until: string | null;
};
export type BatteryInputs = { capacityKwh: string; healthPct: string; healthTestDate: string; healthMethod: string; warrantyUntil: string };
export const emptyBatteryInputs: BatteryInputs = { capacityKwh: "", healthPct: "", healthTestDate: "", healthMethod: "", warrantyUntil: "" };
const emptyColumns: BatteryColumns = {
  battery_capacity_kwh: null, battery_health_pct: null, battery_health_measured_on: null,
  battery_health_method: null, battery_warranty_until: null,
};

function decimal(raw: unknown, min: number, max: number) {
  if (raw === "" || raw == null) return null;
  if (typeof raw !== "number" && (typeof raw !== "string" || !/^\d{1,3}(?:[.,]\d)?$/.test(raw))) return NaN;
  const n = typeof raw === "number" ? raw : Number(raw.replace(",", "."));
  return Number.isFinite(n) && Number.isInteger(n * 10) && n >= min && n <= max ? n : NaN;
}

function calendarDate(raw: unknown, last: string) {
  if (raw === "" || raw == null) return null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw < "1950-01-01" || raw > last) return undefined;
  const n = Date.parse(raw + "T00:00:00Z");
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === raw ? raw : undefined;
}

export function parseEvBattery(fuel: string, value: unknown, now = new Date()):
  { columns: BatteryColumns; error?: never } | { error: string; columns?: never } {
  if (fuel !== electricFuel || value == null) return { columns: { ...emptyColumns } };
  if (typeof value !== "object" || Array.isArray(value)) return { error: "Провери данните за батерията." };
  const b = value as Record<string, unknown>;
  const capacity = decimal(b.capacityKwh, 1, 300);
  const health = decimal(b.healthPct, 1, 100);
  if (Number.isNaN(capacity ?? 0)) return { error: "Капацитетът на батерията трябва да е от 1 до 300 kWh." };
  if (Number.isNaN(health ?? 0)) return { error: "Здравето на батерията трябва да е от 1 до 100%." };
  const testDate = calendarDate(b.healthTestDate, now.toISOString().slice(0, 10));
  const warranty = calendarDate(b.warrantyUntil, "2100-12-31");
  if (warranty === undefined) return { error: "Въведи валидна крайна дата на гаранцията." };
  const method = typeof b.healthMethod === "string" && Object.hasOwn(batteryMethods, b.healthMethod) ? b.healthMethod as BatteryMethod : null;
  const hasMeasurement = health !== null || b.healthTestDate != null && b.healthTestDate !== "" || b.healthMethod != null && b.healthMethod !== "";
  if (hasMeasurement && (health === null || !testDate || !method)) {
    return { error: "За здраве на батерията въведи процент, валидна дата без бъдещо измерване и метод." };
  }
  return { columns: {
    battery_capacity_kwh: capacity, battery_health_pct: health, battery_health_measured_on: testDate ?? null,
    battery_health_method: method, battery_warranty_until: warranty,
  } };
}

export function batteryInputsFromColumns(row: Partial<BatteryColumns>): BatteryInputs {
  return {
    capacityKwh: row.battery_capacity_kwh == null ? "" : String(row.battery_capacity_kwh),
    healthPct: row.battery_health_pct == null ? "" : String(row.battery_health_pct),
    healthTestDate: row.battery_health_measured_on ?? "",
    healthMethod: row.battery_health_method ?? "",
    warrantyUntil: row.battery_warranty_until ?? "",
  };
}
