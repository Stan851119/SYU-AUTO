export type AskingComparison = {
  differencePct: number;
  position: number;
  band: "below" | "within" | "above";
};

// Place low, median, high at 20%, 50%, 80% of the scale. The displayed
// percent is relative to the median; the marker is relative to the range.
export function compareAskingPrice(asking: number, low: number, mid: number, high: number): AskingComparison | null {
  if (![asking, low, mid, high].every((n) => Number.isFinite(n) && n > 0) || low > mid || mid > high) return null;
  const delta = (asking - mid) / mid * 100;
  if (!Number.isFinite(delta)) return null;
  const raw = asking === mid ? 50 : asking < mid
    ? low === mid ? 20 : 50 + 30 * (asking - mid) / (mid - low)
    : high === mid ? 80 : 50 + 30 * (asking - mid) / (high - mid);
  return {
    differencePct: (Math.sign(delta) * Math.round(Math.abs(delta) * 10) / 10) || 0,
    position: Math.min(98, Math.max(2, raw)),
    band: asking < low ? "below" : asking > high ? "above" : "within",
  };
}
