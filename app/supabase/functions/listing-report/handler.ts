import { isUuid, trustedOrigins } from "../guest-listing/intake.ts";

export const challengeAction = "listing_report";
export const maxBodyBytes = 1024;
const reasons = new Set(["scam", "wrong_info", "sold"]);

export type ReportResult = "accepted" | "inactive" | "limited";
export interface ReportBackend {
  verify(token: string): Promise<unknown>;
  submit(listingId: string, reason: string): Promise<ReportResult>;
}

export function acceptsReportChallenge(receipt: unknown, origin: string, now = Date.now()) {
  if (!trustedOrigins.has(origin) || !receipt || typeof receipt !== "object") return false;
  const r = receipt as Record<string, unknown>;
  const at = typeof r.challenge_ts === "string" ? Date.parse(r.challenge_ts) : NaN;
  return r.success === true && r.hostname === new URL(origin).hostname &&
    r.action === challengeAction && at >= now - 5 * 60_000 && at <= now + 30_000;
}

export function parseReport(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const { listingId, reason } = fields;
  if (Object.keys(fields).length !== 2 || typeof listingId !== "string" || !isUuid(listingId) ||
      typeof reason !== "string" || !reasons.has(reason)) return null;
  return { listingId: listingId.toLowerCase(), reason };
}

async function readReport(request: Request) {
  const sizeHeader = request.headers.get("content-length");
  if (sizeHeader !== null && (!/^\d+$/.test(sizeHeader) || Number(sizeHeader) > maxBodyBytes)) return "oversized";
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  let data = "";
  const decode = new TextDecoder("utf-8", { fatal: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => undefined); }, 3_000);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) return null;
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        void reader.cancel().catch(() => undefined);
        return "oversized";
      }
      data += decode.decode(value, { stream: true });
    }
    return parseReport(JSON.parse(data + decode.decode()));
  } catch {
    void reader.cancel().catch(() => undefined);
    return null;
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

export function listingReport(backendForRequest: () => ReportBackend | null) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin") || "";
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    };
    const respond = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });

    if (!trustedOrigins.has(origin)) return respond(403, { error: "Непозволен източник." });
    Object.assign(headers, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, apikey, x-turnstile-token",
    });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return respond(405, { error: "Непозволена заявка." });
    const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (mediaType !== "application/json") return respond(415, { error: "Невалиден формат." });

    const token = request.headers.get("x-turnstile-token");
    if (!token || token.length > 2048) return respond(400, { error: "Завърши проверката за сигурност." });
    const report = await readReport(request);
    if (report === "oversized") return respond(413, { error: "Заявката е твърде голяма." });
    if (!report) return respond(400, { error: "Избери валидна причина за сигнала." });

    const unavailable = () => respond(503, { error: "Сигналите временно не са достъпни. Опитай по-късно." });
    try {
      const backend = backendForRequest();
      if (!backend) return unavailable();
      if (!acceptsReportChallenge(await backend.verify(token), origin)) {
        return respond(400, { error: "Проверката е невалидна. Опитай отново." });
      }
      const result = await backend.submit(report.listingId, report.reason);
      if (result === "accepted") return respond(201, { status: "accepted" });
      if (result === "inactive") return respond(404, { error: "Обявата вече не е налична." });
      if (result === "limited") return respond(429, { error: "Лимитът за сигнали е достигнат. Опитай по-късно." });
      return unavailable();
    } catch { return unavailable(); }
  };
}
