"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type Turnstile = {
  render: (target: HTMLElement, options: {
    sitekey: string;
    action: string;
    theme: "auto";
    callback: (token: string) => void;
    "expired-callback": () => void;
    "error-callback": () => void;
  }) => string;
  remove: (id: string) => void;
};
const getWidget = () => (window as Window & { turnstile?: Turnstile }).turnstile;

export function GuestChallenge({ siteKey, onToken, action = "guest_listing" }: { siteKey: string; onToken: (token: string | null) => void; action?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!ready || !container.current) return;
    const turnstile = getWidget();
    if (!turnstile) { setError(true); onToken(null); return; }
    let active = true;
    try {
      const widget = turnstile.render(container.current, {
        sitekey: siteKey, action, theme: "auto",
        callback(token) { if (active) { setError(false); onToken(token); } },
        "expired-callback"() { if (active) onToken(null); },
        "error-callback"() { if (active) { setError(true); onToken(null); } },
      });
      return () => { active = false; turnstile.remove(widget); };
    } catch { setError(true); onToken(null); }
  }, [ready, siteKey, onToken, action]);

  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive"
      onReady={() => setReady(true)} onError={() => setError(true)} />
    <div ref={container} aria-label="Проверка за сигурност" />
    {error && <p role="alert">Проверката за сигурност не се зареди. Презареди страницата или опитай по-късно.</p>}
  </>;
}
