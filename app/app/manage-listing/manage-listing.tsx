"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { parseGuestSaleToken } from "../../supabase/functions/_shared/guest-sale-token";
import { preparePhoto } from "../../lib/prepare-photo";
import { guestListingEndpoint } from "../../lib/guest-listing-endpoint";
import { EvBatteryFields } from "../ev-battery-fields";
import { batteryInputsFromColumns, electricFuel, emptyBatteryInputs, parseEvBattery, type BatteryInputs } from "../../supabase/functions/_shared/ev-battery";

const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const maxFile = 5 * 1024 * 1024;
type EditableListing = { status: "active" | "pending"; version: string; price: number; description: string; photoCount: number; electric?: boolean; battery?: BatteryInputs };
type Mode = "loading" | "ready" | "confirm" | "busy" | "done" | "invalid" | "unavailable";

function endpoint() {
  if (!projectUrl || !publicKey) throw new Error("Управлението временно не е достъпно.");
  return guestListingEndpoint(projectUrl, process.env.NEXT_PUBLIC_GUEST_LISTING_FUNCTION);
}

function parseEditable(value: unknown): EditableListing | null {
  if (!value || typeof value !== "object") return null;
  const result = value as EditableListing;
  if ((result.status !== "active" && result.status !== "pending") || typeof result.version !== "string" ||
      !Number.isInteger(result.price) || result.price < 1 || typeof result.description !== "string" ||
      !Number.isInteger(result.photoCount) || result.photoCount < 0 || result.photoCount > 8) return null;
  return result;
}

export function ManageListing() {
  const token = useRef("");
  const [mode, setMode] = useState<Mode>("loading");
  const [listing, setListing] = useState<EditableListing | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [battery, setBattery] = useState<BatteryInputs>({ ...emptyBatteryInputs });
  const [keep, setKeep] = useState<number[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [inputVersion, setInputVersion] = useState(0);
  const [previews, setPreviews] = useState<Record<number, string>>({});
  const [previewLoading, setPreviewLoading] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const urls = useRef(new Set<string>());
  const previewsRequest = useRef<AbortController | null>(null);
  const pendingWrite = useRef(false);

  const clearPreviews = useCallback(() => {
    previewsRequest.current?.abort();
    previewsRequest.current = null;
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current.clear();
  }, []);

  const setNewSnapshot = useCallback((next: EditableListing) => {
    clearPreviews();
    setListing(next); setPrice(String(next.price)); setDescription(next.description);
    setBattery(next.battery ?? { ...emptyBatteryInputs });
    setKeep(Array.from({ length: next.photoCount }, (_, index) => index));
    setFiles([]); setInputVersion(v => v + 1);
    setPreviews({}); setPreviewLoading(false); setNeedsReload(false);
  }, [clearPreviews]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token.current) { setMode("invalid"); return; }
    setMode("loading"); setError(""); setNotice("");
    try {
      const response = await fetch(endpoint(), {
        method: "POST", headers: { apikey: publicKey!, "Content-Type": "application/json", "x-guest-action": "read" },
        body: JSON.stringify({ token: token.current }), cache: "no-store",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
      });
      if (signal?.aborted) return;
      if (response.status === 400) { token.current = ""; setMode("invalid"); return; }
      if (response.status === 404) { setMode("unavailable"); return; }
      const result = response.ok ? parseEditable(await response.json()) : null;
      if (!result) throw new Error("Listing not loaded");
      if (signal?.aborted) return;
      setNewSnapshot(result);
      setMode("ready");
    } catch { if (!signal?.aborted) { setError("Не успяхме да заредим обявата. Опитай отново."); setMode("unavailable"); } }
  }, [setNewSnapshot]);

  useEffect(() => {
    if (!token.current) {
      const fragment = window.location.hash.slice(1);
      if (parseGuestSaleToken(fragment)) token.current = fragment;
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    }
    const controller = new AbortController();
    void load(controller.signal);
    return () => { controller.abort(); clearPreviews(); };
  }, [clearPreviews, load]);

  async function loadPreviews() {
    if (!listing || previewLoading || !token.current) return;
    clearPreviews();
    const controller = new AbortController();
    previewsRequest.current = controller;
    setPreviewLoading(true); setPreviews({});
    const authorized = token.current;
    try {
      // Read private photos on demand, one at a time; the browser never sees any storage path.
      for (let index = 0; index < listing.photoCount; index++) {
        const response = await fetch(endpoint(), {
          method: "POST", headers: { apikey: publicKey!, "Content-Type": "application/json", "x-guest-action": "photo" },
          body: JSON.stringify({ token: authorized, version: listing.version, index }),
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 409) { setError("Обявата е променена. Зареди актуалните данни."); setNeedsReload(true); return; }
        if (!response.ok || response.headers.get("content-type") !== "image/jpeg") continue;
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        urls.current.add(url);
        setPreviews(old => ({ ...old, [index]: url }));
      }
    } catch {
      if (!controller.signal.aborted) setError("Не успяхме да покажем всички снимки.");
    } finally { if (!controller.signal.aborted) setPreviewLoading(false); }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!listing || !token.current || mode !== "ready" || pendingWrite.current || needsReload) return;
    const value = Number(price);
    if (!price.trim() || !Number.isInteger(value) || value < 1 || value > 10_000_000 ||
        description.length > 5000 || keep.length + files.length > 8) {
      setError("Провери цената, описанието и избора на снимки."); return;
    }
    const batteryResult = listing.electric ? parseEvBattery(electricFuel, battery) : null;
    if (batteryResult?.error) { setError(batteryResult.error); return; }
    pendingWrite.current = true;
    setError(""); setNotice(""); setMode("busy");
    let requested = false;
    try {
      const form = new FormData();
      form.set("listing", JSON.stringify({ price: value, description, version: listing.version, keep, ...(listing.electric ? { battery } : {}) }));
      for (const [index, file] of files.entries()) {
        let photo = await preparePhoto(file, 1600, 0.76);
        if (photo.size > 1024 * 1024) photo = await preparePhoto(file, 1080, 0.72);
        if (photo.size > 1024 * 1024) throw new Error("Една от снимките е прекалено голяма. Избери по-малка.");
        form.append("photo", photo, `car-${index + 1}.jpg`);
      }
      requested = true;
      const response = await fetch(endpoint(), {
        method: "PUT", headers: { apikey: publicKey!, "x-guest-edit-token": token.current },
        body: form, cache: "no-store", signal: AbortSignal.timeout(90_000),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 409 || response.status === 502 || response.status === 404) setNeedsReload(true);
      if (response.status === 400 && result?.error === "Личният линк е невалиден.") {
        token.current = ""; clearPreviews(); setMode("invalid"); return;
      }
      if (!response.ok) {
        setError(typeof result?.error === "string" ? result.error : "Не успяхме да запазим промените.");
        setMode("ready"); return;
      }
      const next = parseEditable({ ...result, price: value, description: description.trim(), electric: listing.electric, battery: batteryResult?.columns ? batteryInputsFromColumns(batteryResult.columns) : undefined });
      if (!next) throw new Error("Save not confirmed");
      setNewSnapshot(next);
      setNotice(result.unchanged ? "Няма промени за запис." : "Промените са изпратени за преглед. Обявата временно не е публична.");
      setMode("ready");
    } catch (issue) {
      if (requested) setNeedsReload(true);
      setError(requested ? "Не успяхме да потвърдим записа. Зареди актуалните данни, преди да опиташ отново."
        : issue instanceof Error ? issue.message : "Не успяхме да подготвим снимките.");
      setMode("ready");
    } finally { pendingWrite.current = false; }
  }

  async function markSold() {
    if (!token.current || mode !== "confirm" || pendingWrite.current) return;
    pendingWrite.current = true;
    setError(""); setMode("busy");
    try {
      const response = await fetch(endpoint(), {
        method: "PATCH", headers: { apikey: publicKey!, "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.current }), cache: "no-store", signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 400) { token.current = ""; clearPreviews(); setMode("invalid"); return; }
      if (!response.ok || (await response.json()).status !== "archived") throw new Error("Sale not confirmed");
      token.current = ""; clearPreviews(); setMode("done");
    } catch { setError("Не успяхме да потвърдим промяната. Опитай отново."); setMode("confirm"); }
    finally { pendingWrite.current = false; }
  }

  if (mode === "loading") return <p role="status">Зареждаме обявата…</p>;
  if (mode === "invalid") return <p role="alert">Липсва валиден личен линк. Отвори линка от потвърждението за обявата или <a href="/contact">се свържи с MMC AUTO</a>.</p>;
  if (mode === "unavailable") return <div>
    <p role="alert">{error || "Обявата е скрита или вече не е налична за редакция."}</p>
    {error && <button className="text-link" type="button" onClick={() => void load()}>Зареди отново</button>}
  </div>;
  if (mode === "done") return <p role="status">Готово. Обявата вече не се вижда на сайта. Не е изтрита.</p>;
  if (mode === "busy") return <p role="status">Запазваме…</p>;
  if (mode === "confirm") return <div className="guest-management-content">
    <p>Потвърждаваш ли, че колата е продадена? Обявата ще бъде скрита от сайта.</p>
    {error && <p role="alert">{error}</p>}
    <div className="guest-sale-actions">
      <button className="primary-button" type="button" onClick={() => void markSold()}>Да, продадена е</button>
      <button className="text-link" type="button" onClick={() => { setError(""); setMode("ready"); }}>Отказ</button>
    </div>
  </div>;

  return <div className="guest-management-content">
    <p>Пази този линк само за себе си. Можеш да промениш цената, описанието и снимките. След нов запис обявата отива за преглед.</p>
    <p>Статус: {listing?.status === "pending" ? "Чака преглед" : "Публикувана"}</p>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {needsReload && <button className="text-link" type="button" onClick={() => void load()}>Зареди актуалните данни</button>}
    {listing && <form className="post-form listing-editor" onSubmit={save}>
      <label>Цена (€)<input type="number" min={1} max={10000000} step={1} required value={price} onChange={event => setPrice(event.target.value)} /></label>
      <label>Описание<textarea maxLength={5000} rows={5} value={description} onChange={event => setDescription(event.target.value)} /></label>
      {listing.electric && <EvBatteryFields value={battery} onChange={setBattery} />}
      {listing.photoCount > 0 && <div className="existing-photos">
        <h2>Запазени снимки ({keep.length})</h2>
        <button type="button" className="text-link" disabled={previewLoading} onClick={() => void loadPreviews()}>{previewLoading ? "Зареждаме снимките…" : "Покажи снимките"}</button>
        <div className="edit-photo-grid">
          {Array.from({ length: listing.photoCount }, (_, index) => <label className="edit-photo" key={index}>
            {previews[index] ? <img src={previews[index]} alt={`Снимка ${index + 1}`} /> : <span>Снимка {index + 1}</span>}
            <span><input type="checkbox" checked={keep.includes(index)} onChange={event => setKeep(existing => event.target.checked
              ? [...existing, index].sort((a, b) => a - b) : existing.filter(value => value !== index))} /> Запази снимка {index + 1}</span>
          </label>)}
        </div>
      </div>}
      <label className="photo-input">Нови снимки (общо до 8)
        <input key={inputVersion} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event => {
          const selected = Array.from(event.target.files ?? []);
          if (selected.length > 8 || selected.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > maxFile)) {
            setError("Избери до 8 JPG, PNG или WebP снимки, по 5 MB или по-малки.");
            setFiles([]); setInputVersion(v => v + 1); return;
          }
          setError(""); setFiles(selected);
        }} />
        {files.length > 0 && <small>{files.length} нови снимки избрани.</small>}
      </label>
      <button className="primary-button" type="submit" disabled={needsReload}>Изпрати промените за преглед</button>
    </form>}
    <div className="guest-sale-actions">
      <button className="text-link" type="button" onClick={() => { setError(""); setMode("confirm"); }}>Отбележи „Продадено“</button>
    </div>
  </div>;
}
