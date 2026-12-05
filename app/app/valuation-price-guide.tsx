import type { CSSProperties } from "react";
import { compareAskingPrice } from "../lib/valuation-price-comparison";
import styles from "./valuation-price-guide.module.css";

const formatPercent = new Intl.NumberFormat("bg-BG", { maximumFractionDigits: 1 });
const bandLabels = {
  below: "Под диапазона",
  within: "В диапазона",
  above: "Над диапазона",
} as const;

export function ValuationPriceGuide({ asking, low, mid, high }: { asking: number; low: number; mid: number; high: number }) {
  const relative = compareAskingPrice(asking, low, mid, high);
  if (!relative) return null;
  const { differencePct, position, band } = relative;
  return (
    <section className={styles.guide} aria-label="Сравнение на твоята цена">
      <strong>{bandLabels[band]}</strong>
      <p>{differencePct === 0 ? "Около медианната цена на сходните обяви."
        : `${formatPercent.format(Math.abs(differencePct))}% ${differencePct < 0 ? "под" : "над"} медианната цена на сходните обяви.`}</p>
      <div className={styles.track} style={{ "--valuation-position": `${position}%` } as CSSProperties} aria-hidden="true">
        <span /><span /><span /><span /><span />
      </div>
      <div className={styles.labels} aria-hidden="true"><span>По-ниска</span><span>Типична</span><span>По-висока</span></div>
    </section>
  );
}
