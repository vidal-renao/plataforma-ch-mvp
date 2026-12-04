/**
 * Gate 1: Supabase Auth exige captcha en sus endpoints públicos (clave anon), que no pasan por la app. En local,
 * con las claves de prueba de Cloudflare: el token de prueba siempre pasa; sin token, nada.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { anon, call, CAPTCHA, serviceKey } from "./local";

const post = (path: string, body: unknown) =>
  call(path, anon, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("captcha en Supabase Auth", () => {
  it("inicio de sesión directo: sin captcha ni la contraseña correcta entra; con el token, sí", async () => {
    const email = `${randomUUID()}@example.test`;
    const password = randomUUID();
    const created = await call("/auth/v1/admin/users", serviceKey, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    expect(created.ok).toBe(true);
    expect((await post("/auth/v1/token?grant_type=password", { email, password })).ok).toBe(false);
    expect((await post("/auth/v1/token?grant_type=password", { email, password, ...CAPTCHA })).ok).toBe(true);
  });

  it("código o enlace por email directo (/otp, /resend): sin captcha, rechazado", async () => {
    const email = `${randomUUID()}@example.test`;
    expect((await post("/auth/v1/otp", { email, create_user: false })).ok).toBe(false);
    expect((await post("/auth/v1/resend", { email, type: "signup" })).ok).toBe(false);
  });

  it("enlace de recuperación directo: sin captcha, rechazado", async () => {
    const res = await post("/auth/v1/recover", { email: `${randomUUID()}@example.test` });
    expect(res.ok).toBe(false);
  });
});
