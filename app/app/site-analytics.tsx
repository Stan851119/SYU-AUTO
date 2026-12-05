"use client";

import { Analytics } from "@vercel/analytics/next";
import { usePathname } from "next/navigation";

export function SiteAnalytics() {
  const pathname = usePathname();
  return pathname === "/manage-listing" ? null : <Analytics />;
}
