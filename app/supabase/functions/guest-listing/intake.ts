import { electricFuel, parseEvBattery } from "../_shared/ev-battery.ts";
import { parseContactEmail } from "../_shared/contact-email.ts";

export const challengeAction = "guest_listing";
export const maxPhotos = 8;
export const maxPhotoBytes = 1024 * 1024;
export const maxBodyBytes = maxPhotos * maxPhotoBytes + 64 * 1024;
export const photoMime = "image/jpeg";
export const trustedOrigins = new Set(["https://mmcauto.bg", "https://www.mmcauto.bg", "https://syu-auto.vercel.app"]);
export const isUuid = (value: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

// Dashboard-provisioned service owner: reserved, non-deliverable mailbox and
// unconfirmed identity in addition to the configured immutable user ID and ban.
type OwnerIdentity = {
  id: string;
  role?: string;
  email?: string;
  phone?: string;
  confirmed_at?: string | null;
  email_confirmed_at?: string | null;
  phone_confirmed_at?: string | null;
  last_sign_in_at?: string | null;
  is_anonymous?: boolean;
  banned_until?: string | null;
  app_metadata?: { role?: unknown };
};

export function isGuestServiceOwner(user: OwnerIdentity | null | undefined, ownerId: string, now = Date.now()) {
  return !!user && user.id === ownerId && user.role === "authenticated" && user.app_metadata?.role == null
    && user.email === "guest-listings@mmcauto.invalid" && !user.phone && !user.is_anonymous
    && !user.confirmed_at && !user.email_confirmed_at && !user.phone_confirmed_at && !user.last_sign_in_at
    && typeof user.banned_until === "string" && Date.parse(user.banned_until) > now;
}

const fuels = ["Бензин", "Дизел", "Хибрид", "Електрически"];
const gearboxes = ["Ръчна", "Автоматична"];
const bodies = ["Хечбек", "Седан", "Комби", "SUV / Джип", "Купе", "Кабрио", "Бусове"];
const emissions = ["Euro 1", "Euro 2", "Euro 3", "Euro 4", "Euro 5", "Euro 6"];

const boundedText = (value: unknown, min: number, max: number) => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length >= min && text.length <= max && !text.includes("\0") ? text : null;
};
const integer = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

export function parseGuestListing(value: unknown, currentYear = new Date().getUTCFullYear()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const make = boundedText(data.make, 1, 60), model = boundedText(data.model, 1, 80);
  const city = boundedText(data.city, 1, 80), details = boundedText(data.details, 0, 5000);
  const year = integer(data.year, 1950, Math.min(2030, currentYear + 1));
  const mileage = integer(data.mileage, 0, 3_000_000), price = integer(data.price, 1, 10_000_000);
  const { fuel, gearbox, body } = data;
  if (!make || !model || !city || details === null || year === null || mileage === null || price === null ||
      typeof fuel !== "string" || !fuels.includes(fuel) || typeof gearbox !== "string" || !gearboxes.includes(gearbox) ||
      typeof body !== "string" || !bodies.includes(body)) return null;
  const hasPhone = data.contactPhone != null && data.contactPhone !== "";
  const hasEmail = data.contactEmail != null && data.contactEmail !== "";
  const enteredPhone = hasPhone ? boundedText(data.contactPhone, 1, 24)?.replace(/[\s()-]/g, "") : null;
  const phone = enteredPhone?.startsWith("0") ? `+359${enteredPhone.slice(1)}` : enteredPhone;
  const email = hasEmail ? parseContactEmail(data.contactEmail) : null;
  if ((!hasPhone && !hasEmail) ||
      (hasPhone && (!phone || !/^\+[1-9][0-9]{7,14}$/.test(phone) || data.publicPhoneConsent !== true)) ||
      (hasEmail && (!email || data.publicEmailConsent !== true))) return null;
  const electric = fuel === electricFuel;
  const battery = parseEvBattery(fuel, data.battery);
  if (battery.error) return null;
  const emissionClass = electric ? "Нулеви емисии" : data.emissionClass || null;
  if (!electric && emissionClass !== null && (typeof emissionClass !== "string" || !emissions.includes(emissionClass))) return null;
  const co2 = electric ? 0 : data.co2 === null ? null : integer(data.co2, 0, 1000);
  if (!electric && data.co2 !== null && co2 === null) return null;
  return { make, model, city, details, year, mileage_km: mileage, price_eur: price, fuel, gearbox, body,
    contact_phone: phone || null, contact_email: email, emission_class: emissionClass, co2_g_km: co2, ...battery.columns };
}

export function acceptsChallenge(receipt: unknown, origin: string, now = Date.now()) {
  if (!trustedOrigins.has(origin) || !receipt || typeof receipt !== "object") return false;
  const r = receipt as Record<string, unknown>;
  const at = typeof r.challenge_ts === "string" ? Date.parse(r.challenge_ts) : NaN;
  return r.success === true && r.hostname === new URL(origin).hostname && r.action === challengeAction &&
    at >= now - 5 * 60_000 && at <= now + 30_000;
}

export async function boundedMultipart(request: Request, timeoutMs?: number) {
  const type = request.headers.get("content-type");
  if (!type?.toLowerCase().startsWith("multipart/form-data;") || Number(request.headers.get("content-length")) > maxBodyBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0, timedOut = false;
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => undefined);
  }, timeoutMs);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) return null;
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return await new Response(bytes, { headers: { "Content-Type": type } }).formData();
  } catch { return null; }
  finally { if (timer !== undefined) clearTimeout(timer); reader.releaseLock(); }
}
