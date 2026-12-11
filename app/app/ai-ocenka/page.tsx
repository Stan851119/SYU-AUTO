import type { Metadata } from "next";
import MarketplaceHome from "../marketplace-home";
export const metadata: Metadata = { title: "MMC AutoScore AI – безплатна оценка на автомобил", description: "Ценови ориентир от сравними активни обяви, без регистрация." };
export default function Page() { return <MarketplaceHome initialView="valuation" />; }
