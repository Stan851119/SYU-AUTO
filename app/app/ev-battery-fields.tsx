"use client";

import { batteryMethods, type BatteryInputs } from "../supabase/functions/_shared/ev-battery";

type Props = { value: BatteryInputs; onChange: (value: BatteryInputs) => void };

export function EvBatteryFields({ value, onChange }: Props) {
  const update = (key: keyof BatteryInputs, text: string) => onChange({ ...value, [key]: text });
  const measurement = !!(value.healthPct || value.healthTestDate || value.healthMethod);
  return <section className="ev-battery-fields" aria-label="Данни за батерията">
    <h3>Батерия на електромобила</h3>
    <p className="form-note">По желание. Данните са по информация на продавача.</p>
    <div className="form-grid">
      <label>Капацитет на батерията (kWh)<input type="number" inputMode="decimal" min="1" max="300" step="0.1" value={value.capacityKwh} onChange={(e) => update("capacityKwh", e.target.value)} /></label>
      <label>Здраве на батерията (SoH, %)<input type="number" inputMode="decimal" min="1" max="100" step="0.1" required={measurement} value={value.healthPct} onChange={(e) => update("healthPct", e.target.value)} /></label>
      <label>Дата на измерване<input type="date" min="1950-01-01" max={new Date().toISOString().slice(0,10)} required={measurement} value={value.healthTestDate} onChange={(e) => update("healthTestDate", e.target.value)} /></label>
      <label>Метод на измерване<select required={measurement} value={value.healthMethod} onChange={(e) => update("healthMethod", e.target.value)}><option value="">Не е посочен</option>{Object.entries(batteryMethods).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
      <label>Гаранция на батерията до<input type="date" min="1950-01-01" max="2100-12-31" value={value.warrantyUntil} onChange={(e) => update("warrantyUntil", e.target.value)} /></label>
    </div>
    <p className="form-note">За процент на здраве посочи дата и метод на измерването.</p>
  </section>;
}
