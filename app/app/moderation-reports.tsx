"use client";

import { useEffect, useRef, useState } from "react";
import { marketplace } from "../lib/marketplace";
import { listingReportReasons } from "./listing-report";

type ModerationReport = {
  id: string;
  listing_id: string;
  reason: keyof typeof listingReportReasons;
  created_at: string;
};

const dateFormat = new Intl.DateTimeFormat("bg-BG", {
  timeZone: "Europe/Sofia", dateStyle: "medium", timeStyle: "short",
});
const limit = 50;

export function ModerationReports() {
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [dismissal, setDismissal] = useState("");
  const [loadError, setLoadError] = useState("");
  const [dismissError, setDismissError] = useState("");
  const dismissing = useRef(false);

  useEffect(() => {
    const client = marketplace;
    if (!client) return;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setLoadError("");
      try {
        const { data, error } = await client.from("listing_reports")
          .select("id,listing_id,reason,created_at").eq("status", "pending")
          .order("created_at", { ascending: true }).order("id", { ascending: true })
          .limit(limit).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        setReports((data ?? []) as ModerationReport[]);
      } catch {
        if (!controller.signal.aborted) setLoadError("Не успяхме да заредим сигналите.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  async function dismiss(id: string) {
    if (!marketplace || dismissing.current) return;
    dismissing.current = true;
    setDismissal(id);
    setDismissError("");
    try {
      const { error } = await marketplace.from("listing_reports")
        .update({ status: "dismissed" }).eq("id", id).eq("status", "pending");
      if (error) throw error;
      // Refetch to pick up concurrent moderation and the next pending entry.
      setReports(current => current.filter(report => report.id !== id));
      setRefresh(current => current + 1);
    } catch {
      setDismissError("Не успяхме да приключим сигнала. Обнови списъка и опитай отново.");
    } finally {
      dismissing.current = false;
      setDismissal("");
    }
  }

  if (!marketplace) return null;
  return <section className="account-section" aria-label="Сигнали за обяви">
    <div className="account-heading">
      <div>
        <span className="section-kicker">АДМИНИСТРАЦИЯ</span>
        <h2>Сигнали за обяви</h2>
        <p>Приключването на сигнал не променя статуса на обявата.</p>
      </div>
      <button type="button" className="remove-listing" disabled={loading || !!dismissal} onClick={() => {
        setDismissError(""); setRefresh(current => current + 1);
      }}>Обнови</button>
    </div>
    {loading && <p role="status">Зареждане на сигналите…</p>}
    {loadError && <p role="alert">{loadError}</p>}
    {dismissError && <p role="alert">{dismissError}</p>}
    {!loading && !loadError && !reports.length && <p className="account-empty">Няма сигнали за преглед.</p>}
    {!!reports.length && <div className="account-list">{reports.map(report =>
      <article className="account-row" style={{ gridTemplateColumns: "1fr" }} key={report.id}>
        <div>
          <strong>{listingReportReasons[report.reason]}</strong>
          <small>{dateFormat.format(new Date(report.created_at))}</small>
          <a href={`/?listing=${encodeURIComponent(report.listing_id)}`} target="_blank" rel="noopener noreferrer">Отвори обявата</a>
          <button type="button" className="remove-listing" disabled={loading || !!dismissal}
            onClick={() => void dismiss(report.id)}>{dismissal === report.id ? "Записване…" : "Приключи сигнала"}</button>
        </div>
      </article>
    )}</div>}
    {reports.length >= limit && <p className="form-note">Показваме първите {limit} сигнала по ред на получаване.</p>}
  </section>;
}
