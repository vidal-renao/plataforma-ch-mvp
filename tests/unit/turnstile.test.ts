/**
 * Gate 1: captcha (Cloudflare Turnstile). Supabase Auth lo exige en sus endpoints públicos; el registro (que crea
 * la cuenta con la API de administración, sin captcha) lo comprueba en el servidor antes de crear nada.
 */
import { describe, expect, it } from "vitest";
import { captchaEnforcedError, TURNSTILE_TEST_TOKEN, turnstileConfigError, verifyTurnstile } from "@/lib/turnstile";

const SECRET = "1x0000000000000000000000000000000AA";
const answer = (body: unknown, status = 200) => {
  const calls: { url: string; body: string }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: String(init?.body) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
};

describe("verificación de Turnstile en el servidor", () => {
  it("acepta solo una respuesta success: true de Cloudflare, enviando secreto, token e IP", async () => {
    const ok = answer({ success: true });
    expect(await verifyTurnstile(TURNSTILE_TEST_TOKEN, { secret: SECRET, remoteip: "203.0.113.5", fetchImpl: ok.fetchImpl })).toBe(true);
    expect(ok.calls[0]!.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const sent = new URLSearchParams(ok.calls[0]!.body);
    expect([sent.get("secret"), sent.get("response"), sent.get("remoteip")]).toEqual([SECRET, TURNSTILE_TEST_TOKEN, "203.0.113.5"]);
  });

  it("cerrado ante cualquier otra cosa: rechazo, error HTTP, red caída, sin token o sin secreto", async () => {
    expect(await verifyTurnstile("t", { secret: SECRET, fetchImpl: answer({ success: false }).fetchImpl })).toBe(false);
    expect(await verifyTurnstile("t", { secret: SECRET, fetchImpl: answer({ success: true }, 500).fetchImpl })).toBe(false);
    expect(await verifyTurnstile("t", { secret: SECRET, fetchImpl: answer({}).fetchImpl })).toBe(false);
    const down = (async () => Promise.reject(new Error("red"))) as unknown as typeof fetch;
    expect(await verifyTurnstile("t", { secret: SECRET, fetchImpl: down })).toBe(false);
    const never = answer({ success: true });
    expect(await verifyTurnstile("", { secret: SECRET, fetchImpl: never.fetchImpl })).toBe(false);
    expect(await verifyTurnstile("t", { secret: "", fetchImpl: never.fetchImpl })).toBe(false);
    expect(never.calls).toHaveLength(0);
  });
});

describe("configuración del captcha", () => {
  const keys = { NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAreal", TURNSTILE_SECRET_KEY: "0x4AAAAAAAsecret" };
  it("fuera de next dev exige clave pública y secreta", () => {
    expect(turnstileConfigError({})).toBeNull();
    expect(turnstileConfigError({ NODE_ENV: "production" })).toMatch(/TURNSTILE/);
    expect(turnstileConfigError({ VERCEL_ENV: "preview", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x" })).toMatch(/TURNSTILE_SECRET_KEY/);
    expect(turnstileConfigError({ VERCEL_ENV: "production", ...keys })).toBeNull();
  });

  it("en producción rechaza las claves de prueba de Cloudflare (siempre aceptan)", () => {
    expect(turnstileConfigError({ VERCEL_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: keys.TURNSTILE_SECRET_KEY })).toMatch(/test/);
    expect(turnstileConfigError({ VERCEL_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: keys.NEXT_PUBLIC_TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY: SECRET })).toMatch(/test/);
    // tampoco en previews ni en ningún entorno de Vercel (pueden apuntar a la base productiva)
    expect(turnstileConfigError({ VERCEL_ENV: "preview", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: keys.TURNSTILE_SECRET_KEY })).toMatch(/test/);
    // en E2E (next start) sí se usan
    expect(turnstileConfigError({ NODE_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: SECRET })).toBeNull();
  });
});

describe("sonda al arrancar: Supabase exige de verdad el captcha (configuración remota)", () => {
  const reply = (byToken: Record<string, unknown>) => {
    const seen: unknown[] = [];
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { gotrue_meta_security?: { captcha_token?: string } };
      const token = body.gotrue_meta_security?.captcha_token ?? "none";
      seen.push(token);
      return new Response(JSON.stringify(byToken[token]), { status: 400 });
    }) as unknown as typeof fetch;
    return { seen, fetchImpl };
  };
  const failed = { error_code: "captcha_failed" };
  const wrong = { error_code: "invalid_credentials" };

  it("sin token, Supabase debe responder captcha_failed (si no, Bot protection está apagado)", async () => {
    expect(await captchaEnforcedError("http://x", "anon", false, reply({ none: failed }).fetchImpl)).toBeNull();
    expect(await captchaEnforcedError("http://x", "anon", false, reply({ none: wrong }).fetchImpl)).toMatch(/captcha/i);
  });

  it("en producción, tampoco el token de prueba (si no, la secreta es la de prueba)", async () => {
    const strict = reply({ none: failed, [TURNSTILE_TEST_TOKEN]: failed });
    expect(await captchaEnforcedError("http://x", "anon", true, strict.fetchImpl)).toBeNull();
    expect(strict.seen).toEqual(["none", TURNSTILE_TEST_TOKEN]);
    expect(await captchaEnforcedError("http://x", "anon", true, reply({ none: failed, [TURNSTILE_TEST_TOKEN]: wrong }).fetchImpl)).toMatch(/test/i);
  });

  it("sin respuesta clara, error (no arranca)", async () => {
    const down = (async () => Promise.reject(new Error("red"))) as unknown as typeof fetch;
    expect(await captchaEnforcedError("http://x", "anon", false, down)).toMatch(/captcha/i);
  });
});
