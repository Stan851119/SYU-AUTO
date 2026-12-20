import { manageGuestListing, InvalidGuestPhoto, type GuestEditBackend } from "./edit.ts";
export { InvalidGuestPhoto } from "./edit.ts";
import { readGuestSaleToken } from "../_shared/guest-sale-token.ts";
import { acceptsChallenge, boundedMultipart, isUuid, maxPhotoBytes, maxPhotos, parseGuestListing, photoMime, trustedOrigins } from "./intake.ts";

type Fields = NonNullable<ReturnType<typeof parseGuestListing>>;
export type PendingListing = Fields & { id: string; seller_id: string; status: "pending"; photo_paths: string[] };

export interface GuestListingBackend {
  ownerId: string;
  edit?: GuestEditBackend;
  verify(token: string): Promise<unknown>;
  claimQuota(contact: string): Promise<boolean>;
  validateOwner(): Promise<boolean>;
  writePhoto(path: string, file: File): Promise<void>;
  removePhotos(paths: string[]): Promise<void>;
  insertPending(listing: PendingListing): Promise<void>;
  issueSaleToken(id: string): Promise<string>;
  verifySaleToken(token: string): Promise<string | null>;
  markListingSold(id: string): Promise<void>;
}

export function guestIntake(backendForRequest: () => GuestListingBackend | null) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("Origin") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin" };
    const respond = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });
    if (!trustedOrigins.has(origin)) return respond(403, { error: "Непозволен източник." });
    Object.assign(headers, {
      "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, PATCH, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, apikey, x-turnstile-token, x-guest-edit-token, x-guest-action",
    });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST" && request.method !== "PATCH" && request.method !== "PUT") return respond(405, { error: "Непозволена заявка." });

    const unavailable = () => respond(503, { error: "Изпращането без профил временно не е достъпно. Опитай по-късно." });
    let backend: GuestListingBackend | null;
    try { backend = backendForRequest(); } catch { return unavailable(); }
    if (!backend || !isUuid(backend.ownerId)) return unavailable();
    if (request.method === "PATCH") {
      const saleToken = await readGuestSaleToken(request);
      const invalid = () => respond(400, { error: "Личният линк е невалиден. Използвай линка, който получи при подаване." });
      if (!saleToken) return invalid();
      try {
        const listingId = await backend.verifySaleToken(saleToken);
        if (!listingId || !isUuid(listingId)) return invalid();
        if (!await backend.validateOwner()) return unavailable();
        // Return a generic, idempotent result. Never return listing or seller data.
        await backend.markListingSold(listingId);
        return respond(200, { status: "archived" });
      } catch { return unavailable(); }
    }
    const manageAction = request.headers.get("x-guest-action");
    if (request.method === "PUT" || manageAction === "read" || manageAction === "photo") {
      return backend.edit ? await manageGuestListing(request, { ...backend, edit: backend.edit }, headers) : unavailable();
    }
    const token = request.headers.get("x-turnstile-token");
    if (!token || token.length > 2048) return respond(400, { error: "Завърши проверката за сигурност." });
    try {
      if (!acceptsChallenge(await backend.verify(token), origin)) return respond(400, { error: "Проверката е невалидна. Опитай отново." });
    } catch { return unavailable(); }

    const form = await boundedMultipart(request);
    if (!form) return respond(413, { error: "Формулярът или снимките са твърде големи или невалидни." });
    const data = form.getAll("listing");
    const files = form.getAll("photo");
    if (data.length !== 1 || typeof data[0] !== "string" || data[0].length > 16384 ||
        Array.from(form.keys()).some(key => key !== "listing" && key !== "photo")) {
      return respond(400, { error: "Невалиден формуляр." });
    }
    let fields: ReturnType<typeof parseGuestListing>;
    try { fields = parseGuestListing(JSON.parse(data[0])); } catch { fields = null; }
    if (!fields) return respond(400, { error: "Добави валиден телефон или имейл и потвърди кои данни могат да се публикуват." });
    if (files.length > maxPhotos || files.some(file => typeof file === "string" ||
        file.type !== photoMime || file.size < 1 || file.size > maxPhotoBytes)) {
      return respond(400, { error: "Добави до 8 подготвени JPG снимки, до 1 MB всяка." });
    }

    try {
      if (!await backend.validateOwner()) return unavailable();
      // Preserve the per-phone quota key for existing clients; email-only ads
      // use a separate normalized namespace and the same global limit.
      const quotaContact = fields.contact_phone ?? (fields.contact_email ? "email:" + fields.contact_email.toLowerCase() : null);
      if (!quotaContact) return respond(400, { error: "Добави телефон или имейл за връзка." });
      if (!await backend.claimQuota(quotaContact)) return respond(429, { error: "Лимитът за гост обяви е достигнат. Опитай по-късно." });
    } catch { return unavailable(); }

    const id = crypto.randomUUID();
    let saleToken: string;
    try { saleToken = await backend.issueSaleToken(id); }
    catch { return unavailable(); }
    const stored: string[] = [];
    // Stage only bounded, server-sanitized JPEGs inside the existing private bucket.
    for (const file of files as File[]) {
      const path = `${backend.ownerId}/${id}/${crypto.randomUUID()}.jpg`;
      try { await backend.writePhoto(path, file); stored.push(path); }
      catch (error) {
        await backend.removePhotos([...stored, path]).catch(() => undefined);
        if (error instanceof InvalidGuestPhoto) return respond(400, { error: "Една от снимките не може да бъде обработена. Избери друга." });
        return unavailable();
      }
    }

    try {
      // Neither status, seller ID nor photo paths can come from visitor input.
      await backend.insertPending({ ...fields, id, seller_id: backend.ownerId, status: "pending", photo_paths: stored });
    } catch {
      // A transport error may follow a committed INSERT. Never delete its linked photos on an uncertain outcome.
      // Unreferenced objects remain private and are cleaned after checking the listing UUID.
      return respond(502, { error: "Не успяхме да потвърдим получаването. Запази кода и се свържи с нас, преди да изпращаш отново.", id });
    }
    return respond(201, { status: "pending", id, saleToken });
  };
}
