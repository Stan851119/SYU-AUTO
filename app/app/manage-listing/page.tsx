import type { Metadata } from "next";
import { ManageListing } from "./manage-listing";

export const metadata: Metadata = {
  title: "Управлявай обявата",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ManageListingPage() {
  return <main className="page-width interior guest-management-page">
    <a className="back-link" href="/">← Начало на MMC AUTO</a>
    <div className="detail-panel">
      <span className="section-kicker">MMC AUTO</span>
      <h1>Управлявай обявата</h1>
      <ManageListing />
    </div>
  </main>;
}
