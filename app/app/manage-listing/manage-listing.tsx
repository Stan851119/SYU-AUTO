"use client";

import { useEffect, useRef, useState } from "react";
import { parseGuestSaleToken } from "../../supabase/functions/_shared/guest-sale-token";

const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export function ManageListing() {
  const token = useRef("");
  const [state, setState] = useState<"loading" | "ready" | "confirm" | "busy" | "done" | "invalid">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token.current) {
      const fragment = window.location.hash.slice(1);
      if (parseGuestSaleToken(fragment)) token.current = fragment;
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    }
    setState(token.current ? "ready" : "invalid");
  }, []);

  async function markSold() {
    if (!projectUrl || !publicKey || state !== "confirm" || !token.current) {
      setError("Управлението временно не е достъпно.");
      return;
    }
    setError(""); setState("busy");
    try {
      const response = await fetch(`${projectUrl.replace(/\/$/, "")}/functions/v1/guest-listing`, {
        method: "PATCH", headers: { apikey: publicKey, "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.current }), cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 400) { token.current = ""; setState("invalid"); return; }
      if (!response.ok || (await response.json()).status !== "archived") throw new Error("Sale not confirmed");
      token.current = "";
      setState("done");
    } catch { setError("Не успяхме да потвърдим промяната. Опитай отново."); setState("confirm"); }
  }

  if (state === "loading") return <p role="status">Проверявам линка…</p>;
  if (state === "invalid") return <p role="alert">Липсва валиден личен линк. Отвори линка от потвърждението за обявата или <a href="/contact">се свържи с MMC AUTO</a>.</p>;
  if (state === "done") return <p role="status">Готово. Обявата вече не се вижда на сайта. Не е изтрита.</p>;
  return <div className="guest-management-content">
    <p>{state === "ready" ? "Ако колата е продадена, можеш да скриеш обявата, без да я изтриваш." : "Потвърждаваш ли, че колата е продадена? Обявата ще бъде скрита от сайта."}</p>
    {error && <p role="alert">{error}</p>}
    <div className="guest-sale-actions">
      {state === "ready" ? <button className="primary-button" type="button" onClick={() => setState("confirm")}>Отбележи „Продадено“</button>
        : <><button className="primary-button" type="button" disabled={state === "busy"} onClick={markSold}>{state === "busy" ? "Запазване…" : "Да, продадена е"}</button>
          <button className="text-link" type="button" disabled={state === "busy"} onClick={() => { setError(""); setState("ready"); }}>Отказ</button></>}
    </div>
  </div>;
}
