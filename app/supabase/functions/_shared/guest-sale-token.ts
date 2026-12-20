const tokenFormat = /^v1\.([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.([0-9a-f]{64})$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const utf8 = new TextEncoder();

export function parseGuestSaleToken(token: unknown) {
  if (typeof token !== "string" || token.length !== 104) return null;
  const match = tokenFormat.exec(token);
  return match ? { id: match[1], mac: match[2] } : null;
}

function saleScope(ownerId: string, listingId: string) {
  return utf8.encode(`mmc-guest-mark-sold-v1:${ownerId}:${listingId}`);
}

export async function makeGuestSaleAccess(secret: string, ownerId: string) {
  if (secret.length < 32 || !uuid.test(ownerId)) throw new Error("Missing sale-link configuration");
  const key = await crypto.subtle.importKey("raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return {
    async issue(listingId: string) {
      if (!uuid.test(listingId)) throw new Error("Invalid listing identifier");
      const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, saleScope(ownerId, listingId)));
      return `v1.${listingId}.${Array.from(mac, n => n.toString(16).padStart(2, "0")).join("")}`;
    },
    async verify(token: string) {
      const parsed = parseGuestSaleToken(token);
      if (!parsed) return null;
      const signature = Uint8Array.from(parsed.mac.match(/../g)!, byte => Number.parseInt(byte, 16));
      return await crypto.subtle.verify("HMAC", key, signature, saleScope(ownerId, parsed.id)) ? parsed.id : null;
    },
  };
}

export async function readGuestSaleToken(request: Request, timeoutMs = 5000) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return null;
  const maxBytes = 512;
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(maxBytes);
  let length = 0, timedOut = false;
  const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => undefined); }, timeoutMs);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) return null;
      if (done) break;
      if (length + value.byteLength > maxBytes) { void reader.cancel().catch(() => undefined); return null; }
      buffer.set(value, length);
      length += value.byteLength;
    }
  } catch { return null; }
  finally { clearTimeout(timer); reader.releaseLock(); }
  try {
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)));
    return data && typeof data === "object" && Object.keys(data).length === 1 && parseGuestSaleToken(data.token) ? data.token as string : null;
  } catch { return null; }
}
