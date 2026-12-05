import { NextRequest, NextResponse } from "next/server";
import { readLimitedJson, RequestError } from "../../../lib/request-security";
import { estimateCar, isValuableCondition, parseValuationInput } from "../../../lib/valuation";
import { estimateWithAtlas } from "../../../lib/valuation-atlas";
import { mmcListingsProvider } from "../../../lib/valuation-provider";

export const runtime = "nodejs";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return json({ error: "Непозволен източник на заявката." }, 403);
  }
  const asOf = new Date();
  let payload: unknown;
  try {
    payload = await readLimitedJson(request, 2048);
  } catch (error) {
    return json({ error: error instanceof RequestError ? error.message : "Невалидна заявка." },
      error instanceof RequestError ? error.status : 400);
  }
  const input = parseValuationInput(payload, asOf);
  if (!input) return json({ error: "Провери данните за автомобила и опитай отново." }, 400);

  try {
    // Known damage is not modelled. No market query or alternate/demo money is needed.
    const snapshot = isValuableCondition(input.exterior)
      ? await mmcListingsProvider.loadComparables(input, asOf)
      : { source: "mmc_active_listings" as const, priceBasis: "asking_prices" as const, asOf: asOf.toISOString(), rows: [] };
    const result = estimateCar(input, snapshot);
    if (result.status !== "insufficient_data") return json(result);
    return json(await estimateWithAtlas(input, asOf) ?? result);
  } catch {
    const fallback = await estimateWithAtlas(input, asOf);
    if (fallback) return json(fallback);
    return json({ error: "Данните за оценка временно не са достъпни. Опитай отново по-късно." }, 503);
  }
}
