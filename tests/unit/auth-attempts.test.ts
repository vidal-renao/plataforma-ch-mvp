/**
 * Gate 1 (revisión Opus del captcha, M1): un captcha rechazado por Supabase no gasta el presupuesto de la cuenta.
 * Si no, el bloqueo malicioso (inicio de sesión y recuperación) seguiría saliendo gratis con tokens falsos. (En
 * local la clave secreta de prueba de Cloudflare acepta cualquier token, así que esto solo se puede probar aquí.)
 */
import { describe, expect, it } from "vitest";
import { attemptReset, attemptSignin } from "@/lib/auth-attempts";
import { createMemoryStore, RESET_BUDGET, SIGNIN_BUDGET } from "@/lib/parser-budget";

const env = { TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: "secreto-de-prueba-con-longitud-suficiente" };
const headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.77" });
const captchaFailed = async () => ({ code: "captcha_failed" as string | undefined, ok: false });
const wrongPassword = async () => ({ code: "invalid_credentials" as string | undefined, ok: false });
const success = async () => ({ code: undefined, ok: true });

describe("inicio de sesión", () => {
  it("captcha rechazado: 'captcha' y el intento se devuelve (no hay bloqueo gratis)", async () => {
    const store = createMemoryStore();
    for (let i = 0; i <= SIGNIN_BUDGET.ip * 2; i++) {
      expect(await attemptSignin({ headers, email: "victima@example.test", store, env, signIn: captchaFailed })).toBe("captcha");
    }
    expect(await attemptSignin({ headers, email: "victima@example.test", store, env, signIn: success })).toBe("ok");
  });

  it("contraseña errónea: cuenta; acceso correcto: no cuenta", async () => {
    const store = createMemoryStore();
    for (let i = 0; i < SIGNIN_BUDGET.ip; i++) expect(await attemptSignin({ headers, email: `p${i}@example.test`, store, env, signIn: wrongPassword })).toBe("failed");
    expect(await attemptSignin({ headers, email: "otra@example.test", store, env, signIn: success })).toBe("limited");
    const fresh = createMemoryStore();
    for (let i = 0; i <= SIGNIN_BUDGET.ip; i++) expect(await attemptSignin({ headers, email: "ana@example.test", store: fresh, env, signIn: success })).toBe("ok");
  });

  it("almacén caído: 'unavailable' sin llamar a Supabase", async () => {
    let called = false;
    const broken = { take: async () => Promise.reject(new Error("db")), settle: async () => {} };
    const signIn = async () => ((called = true), { code: undefined, ok: true });
    expect(await attemptSignin({ headers, email: "x@example.test", store: broken, env, signIn })).toBe("unavailable");
    expect(called).toBe(false);
  });
});

describe("enlace de recuperación", () => {
  it("captcha rechazado: 'captcha' y la petición se devuelve", async () => {
    const store = createMemoryStore();
    for (let i = 0; i <= RESET_BUDGET.email * 2; i++) {
      expect(await attemptReset({ headers, email: "victima@example.test", store, env, send: captchaFailed })).toBe("captcha");
    }
    expect(await attemptReset({ headers, email: "victima@example.test", store, env, send: success })).toBe("sent");
  });

  it("cualquier otro error de Supabase se responde como enviado y cuenta (sin oráculo)", async () => {
    const store = createMemoryStore();
    const results: string[] = [];
    for (let i = 0; i <= RESET_BUDGET.email; i++) results.push(await attemptReset({ headers, email: "ana@example.test", store, env, send: wrongPassword }));
    expect(results).toEqual([...Array(RESET_BUDGET.email).fill("sent"), "limited"]);
  });
});
