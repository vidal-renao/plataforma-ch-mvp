"use client";

/**
 * Widget de Cloudflare Turnstile (Gate 1). Renderizado explícito: también aparece tras una navegación en el
 * cliente, cuando el script ya estaba cargado. Añade al formulario el campo `cf-turnstile-response`.
 */
import Script from "next/script";
import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: { render(element: HTMLElement, options: Record<string, unknown>): string; remove(id: string): void };
  }
}

export function Turnstile({ siteKey, notice }: { siteKey: string; notice: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!loaded || !container.current || !window.turnstile) return;
    const id = window.turnstile.render(container.current, { sitekey: siteKey, "response-field-name": "cf-turnstile-response" });
    return () => window.turnstile?.remove(id);
  }, [loaded, siteKey]);

  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={() => setLoaded(true)} />
      <div ref={container} data-testid="captcha" />
      <p className="text-sm text-gray-600">{notice}</p>
    </>
  );
}
