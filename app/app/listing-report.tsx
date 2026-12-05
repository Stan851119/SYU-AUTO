"use client";

import { useRef, useState, type FormEvent } from "react";
import { GuestChallenge } from "./guest-challenge";

const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const listingReportReasons = {
  scam: "Съмнение за измама",
  wrong_info: "Невярна информация",
  sold: "Автомобилът е продаден",
} as const;

export function ListingReport({ listingId }: { listingId: string | number }) {
  if (typeof listingId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(listingId) ||
      !siteKey || !url || !key) return null;
  return <ReportForm key={listingId} listingId={listingId} siteKey={siteKey} url={url} apiKey={key} />;
}

function ReportForm({ listingId, siteKey, url, apiKey }: {
  listingId: string;
  siteKey: string;
  url: string;
  apiKey: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [widgetVersion, setWidgetVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !token || !Object.hasOwn(listingReportReasons, reason)) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${url.replace(/\/$/, "")}/functions/v1/listing-report`, {
        method: "POST",
        headers: { apikey: apiKey, "Content-Type": "application/json", "x-turnstile-token": token },
        body: JSON.stringify({ listingId, reason }),
        credentials: "omit",
        signal: AbortSignal.timeout(17_000),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 201 && result?.status === "accepted") {
        setSent(true);
        setOpen(false);
      } else {
        const feedback: Record<number, string> = {
          400: "Сигналът не е приет. Избери причина и завърши новата проверка.",
          404: "Обявата вече не е налична.",
          429: "Лимитът за сигнали е достигнат. Опитай по-късно.",
          503: "В момента не можем да потвърдим сигнала. Опитай по-късно.",
        };
        setError(feedback[response.status] || "Не успяхме да потвърдим получаването на сигнала.");
      }
    } catch {
      setError("Не успяхме да потвърдим получаването на сигнала.");
    } finally {
      // Turnstile tokens are single-use, even when the response is lost.
      setToken(null);
      setWidgetVersion(version => version + 1);
      sending.current = false;
      setBusy(false);
    }
  }

  return <section aria-label="Сигнал за обява" style={{ marginTop: 16 }}>
    {sent ? <p role="status">Благодарим. Получихме сигнала за преглед.</p>
      : <><button type="button" className="remove-listing" aria-expanded={open} disabled={busy} onClick={() => {
        setOpen(!open); setToken(null); setError("");
      }}>{open ? "Затвори формуляра" : "Подай сигнал за обявата"}</button>
      {open && <form onSubmit={submit} style={{ display: "grid", gap: 10, marginTop: 12 }}>
        <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
          <label>Причина за сигнала
            <select required disabled={busy} value={reason} onChange={event => setReason(event.target.value)}>
              <option value="">Избери причина</option>
              {Object.entries(listingReportReasons).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <p className="form-note">Не се изискват профил или данни за контакт. Сигналът се преглежда от модератор.</p>
        <GuestChallenge key={widgetVersion} siteKey={siteKey} action="listing_report" onToken={setToken} />
        {error && <p role="alert">{error}</p>}
        <button className="primary-button" type="submit" disabled={busy || !token || !reason}>
          {busy ? "Изпращане…" : "Изпрати сигнала"}
        </button>
      </form>}</>}
  </section>;
}
