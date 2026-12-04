/**
 * Revisión Opus de la recuperación (B4): el destino del enlace no puede salir de cabeceras de la petición fuera
 * de `next dev`; si la lista de redirecciones de Supabase fuera laxa, un Origin falso recibiría el código.
 */
import { describe, expect, it } from "vitest";
import { appOriginError, recoveryRedirect } from "@/lib/supabase/recovery";

describe("destino del enlace de recuperación", () => {
  it("desplegado o con next start: siempre APP_ORIGIN, nunca la cabecera Origin", () => {
    const env = { NODE_ENV: "production", APP_ORIGIN: "https://app.example.ch" };
    expect(recoveryRedirect(env, "https://evil.test", "es")).toBe("https://app.example.ch/api/auth/callback?locale=es");
    expect(recoveryRedirect({ VERCEL_ENV: "preview", APP_ORIGIN: "https://app.example.ch/" }, null, "de")).toBe(
      "https://app.example.ch/api/auth/callback?locale=de",
    );
  });

  it("sin APP_ORIGIN válido fuera de next dev: no hay destino y el arranque falla", () => {
    expect(recoveryRedirect({ NODE_ENV: "production" }, "https://evil.test", "es")).toBeNull();
    expect(appOriginError({ NODE_ENV: "production" })).toMatch(/APP_ORIGIN/);
    expect(appOriginError({ VERCEL_ENV: "production", APP_ORIGIN: "nada" })).toMatch(/APP_ORIGIN/);
    expect(appOriginError({ VERCEL_ENV: "production", APP_ORIGIN: "https://app.example.ch/ruta" })).toMatch(/APP_ORIGIN/);
    expect(appOriginError({ VERCEL_ENV: "production", APP_ORIGIN: "https://app.example.ch" })).toBeNull();
    expect(appOriginError({})).toBeNull();
  });

  it("solo con next dev se usa el Origin del navegador", () => {
    expect(recoveryRedirect({ NODE_ENV: "development" }, "http://localhost:3000", "en")).toBe("http://localhost:3000/api/auth/callback?locale=en");
    expect(recoveryRedirect({ NODE_ENV: "development" }, "no es una url", "en")).toBeNull();
  });
});
