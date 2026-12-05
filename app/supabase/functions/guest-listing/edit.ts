import { batteryInputsFromColumns, electricFuel, parseEvBattery, type BatteryColumns } from "../_shared/ev-battery.ts";
import { parseGuestSaleToken } from "../_shared/guest-sale-token.ts";
import { boundedMultipart, isUuid, maxPhotoBytes, maxPhotos, photoMime } from "./intake.ts";

export type GuestEditSnapshot = Partial<BatteryColumns> & {
  fuel: string;
  status: "active" | "pending";
  updated_at: string;
  price_eur: number;
  details: string;
  photo_paths: string[];
  contact_phone: string | null;
  contact_email: string | null;
};
export type GuestEditUpdate = Partial<BatteryColumns> & { price_eur: number; details: string; photo_paths: string[]; status: "pending" };

export type GuestEditBackend = {
  load(id: string): Promise<GuestEditSnapshot | null>;
  update(id: string, snapshot: GuestEditSnapshot, next: GuestEditUpdate): Promise<string | null>;
  photo(path: string): Promise<Blob | null>;
};

type Dependencies = {
  ownerId: string;
  edit: GuestEditBackend;
  verifySaleToken(token: string): Promise<string | null>;
  validateOwner(): Promise<boolean>;
  claimQuota(contact: string): Promise<boolean>;
  writePhoto(path: string, file: File): Promise<void>;
  removePhotos(paths: string[]): Promise<void>;
};

export class InvalidGuestPhoto extends Error {}

const validVersion = (value: unknown) =>
  typeof value === "string" && value.length <= 48 && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const imagePath = (owner: string, id: string, path: string) => {
  const prefix = `${owner}/${id}/`;
  return path.startsWith(prefix) && /^[a-f0-9-]{36}\.jpg$/.test(path.slice(prefix.length));
};

function parseEdit(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { price, description, version, keep } = value as Record<string, unknown>;
  if (typeof price !== "number" || !Number.isInteger(price) || price < 1 || price > 10_000_000 ||
      typeof description !== "string" || description.length > 5000 || description.includes("\0") ||
      typeof version !== "string" || !validVersion(version) || !Array.isArray(keep) || keep.length > maxPhotos ||
      !keep.every(i => typeof i === "number" && Number.isInteger(i) && i >= 0 && i < maxPhotos) ||
      new Set(keep).size !== keep.length) return null;
  return { price, description: description.trim(), version, keep: keep as number[], battery: (value as Record<string, unknown>).battery };
}

async function parsePrivateRequest(request: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return null;
  const r = request.body?.getReader();
  if (!r) return null;
  const bytes = new Uint8Array(512);
  let length = 0, timedOut = false;
  const timer = setTimeout(() => { timedOut = true; void r.cancel().catch(() => undefined); }, 5000);
  try {
    while (true) {
      const { done, value } = await r.read();
      if (timedOut) return null;
      if (done) break;
      if (length + value.byteLength > bytes.length) { void r.cancel().catch(() => undefined); return null; }
      bytes.set(value, length);
      length += value.byteLength;
    }
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
    if (!value || typeof value !== "object" || Array.isArray(value) || !parseGuestSaleToken(value.token)) return null;
    return value as { token: string; version?: unknown; index?: unknown };
  } catch { return null; }
  finally { clearTimeout(timer); r.releaseLock(); }
}

export async function manageGuestListing(request: Request, backend: Dependencies, headers: Record<string, string>) {
  const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });
  const denied = () => json(400, { error: "Личният линк е невалиден." });
  const unavailable = () => json(503, { error: "Управлението временно не е достъпно." });
  const conflict = () => json(409, { error: "Обявата е променена междувременно. Зареди актуалните данни." });
  const action = request.headers.get("x-guest-action");
  const isEdit = request.method === "PUT";
  const payload = isEdit ? null : await parsePrivateRequest(request);
  const token = isEdit ? request.headers.get("x-guest-edit-token") : payload?.token;
  if (!parseGuestSaleToken(token)) return denied();
  try {
    const id = await backend.verifySaleToken(token!);
    if (!id || !isUuid(id)) return denied();
    if (!await backend.validateOwner()) return unavailable();
    const snapshot = await backend.edit.load(id);
    if (!snapshot || (snapshot.status !== "active" && snapshot.status !== "pending")) {
      return json(404, { error: "Обявата вече не е достъпна за редакция." });
    }
    if (!Array.isArray(snapshot.photo_paths) || snapshot.photo_paths.length > maxPhotos) return unavailable();
    if (!isEdit && action !== "photo") {
      return json(200, {
        status: snapshot.status, version: snapshot.updated_at, price: snapshot.price_eur,
        description: snapshot.details, photoCount: snapshot.photo_paths.length,
        ...(snapshot.fuel === electricFuel ? { electric: true, battery: batteryInputsFromColumns(snapshot) } : {}),
      });
    }
    if (!isEdit) {
      if (!payload || !validVersion(payload.version) || typeof payload.index !== "number" ||
          !Number.isInteger(payload.index) || payload.index < 0 || payload.index >= maxPhotos) return denied();
      if (snapshot.updated_at !== payload.version) return conflict();
      const path = snapshot.photo_paths[payload.index];
      if (!path || !imagePath(backend.ownerId, id, path)) return json(404, { error: "Снимката не е налична." });
      const blob = await backend.edit.photo(path);
      if (!blob || !blob.size || blob.size > 5 * maxPhotoBytes || blob.type !== photoMime) return json(404, { error: "Снимката не е налична." });
      return new Response(blob, { status: 200, headers: { ...headers, "Content-Type": photoMime, "X-Content-Type-Options": "nosniff" } });
    }
    const form = await boundedMultipart(request, 30_000);
    if (!form) return json(413, { error: "Формулярът или снимките са твърде големи или невалидни." });
    const data = form.getAll("listing");
    const files = form.getAll("photo");
    if (data.length !== 1 || typeof data[0] !== "string" || data[0].length > 16384 ||
        Array.from(form.keys()).some(key => key !== "listing" && key !== "photo")) return json(400, { error: "Невалиден формуляр." });
    let changes: ReturnType<typeof parseEdit> = null;
    try { changes = parseEdit(JSON.parse(data[0])); } catch { /* Invalid JSON. */ }
    if (!changes) return json(400, { error: "Провери цената, описанието и избора на снимки." });
    if (changes.version !== snapshot.updated_at) return conflict();
    if (changes.keep.length + files.length > maxPhotos || files.some(value => typeof value === "string" ||
        value.type !== photoMime || value.size < 1 || value.size > maxPhotoBytes)) return json(400, { error: "Избери общо до 8 подготвени JPG снимки." });
    const kept = changes.keep.map(index => snapshot.photo_paths[index]);
    if (kept.some(path => !path || !imagePath(backend.ownerId, id, path))) return json(400, { error: "Невалиден избор на снимки." });
    const parsedBattery = snapshot.fuel === electricFuel && changes.battery !== undefined
      ? parseEvBattery(electricFuel, changes.battery) : null;
    if (parsedBattery?.error) return json(400, { error: parsedBattery.error });
    const batteryColumns = parsedBattery?.columns;
    const updatedBattery = batteryColumns && (Object.keys(batteryColumns) as Array<keyof BatteryColumns>)
      .some(key => (snapshot[key] ?? null) !== batteryColumns[key]);
    const changed = updatedBattery || snapshot.price_eur !== changes.price || snapshot.details !== changes.description || files.length > 0 ||
      kept.length !== snapshot.photo_paths.length || kept.some((path, i) => path !== snapshot.photo_paths[i]);
    if (!changed) return json(200, { status: snapshot.status, version: snapshot.updated_at, photoCount: kept.length, unchanged: true });
    const quotaContact = snapshot.contact_phone ?? (snapshot.contact_email ? "email:" + snapshot.contact_email.toLowerCase() : null);
    if (!quotaContact) return unavailable();
    if (!await backend.claimQuota(quotaContact)) return json(429, { error: "Достигнат е лимитът за промени. Опитай по-късно." });
    const staged: string[] = [];
    for (const file of files as File[]) {
      const path = `${backend.ownerId}/${id}/${crypto.randomUUID()}.jpg`;
      try { await backend.writePhoto(path, file); staged.push(path); }
      catch (error) {
        await backend.removePhotos([...staged, path]).catch(() => undefined);
        if (error instanceof InvalidGuestPhoto) return json(400, { error: "Една от снимките не може да бъде обработена." });
        return unavailable();
      }
    }
    let version: string | null;
    try {
      version = await backend.edit.update(id, snapshot, {
        price_eur: changes.price, details: changes.description, photo_paths: [...kept, ...staged], status: "pending", ...batteryColumns,
      });
    } catch {
      // The update might have committed; never remove any version of its photos on an uncertain outcome.
      return json(502, { error: "Не успяхме да потвърдим записа. Зареди актуалните данни, преди да опиташ отново." });
    }
    if (!version) {
      await backend.removePhotos(staged).catch(() => undefined);
      return conflict();
    }
    const removed = snapshot.photo_paths.filter(path => !kept.includes(path) && imagePath(backend.ownerId, id, path));
    await backend.removePhotos(removed).catch(() => undefined);
    return json(200, { status: "pending", version, photoCount: kept.length + staged.length });
  } catch { return unavailable(); }
}
