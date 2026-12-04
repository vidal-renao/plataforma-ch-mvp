/**
 * Gate 1: fuerza bruta por el camino DIRECTO a Supabase (`POST /auth/v1/token`, clave anon pública), que no pasa
 * por la acción de servidor. El hook "Password Verification Attempt" lo limita por cuenta dentro de GoTrue.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { anon, call, CAPTCHA, serviceKey } from "./local";

async function account() {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const res = await call("/auth/v1/admin/users", serviceKey, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!res.ok) throw new Error(`admin create: ${res.status}`);
  return { email, password };
}
const token = (email: string, password: string) =>
  call("/auth/v1/token?grant_type=password", anon, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // con captcha válido: lo que se prueba es el hook, no el captcha
    body: JSON.stringify({ email, password, ...CAPTCHA }),
  });

describe("hook de verificación de contraseña", () => {
  it("tras 50 fallos directos contra una cuenta, ni la contraseña correcta entra; otra cuenta sí", { timeout: 60_000 }, async () => {
    const victim = await account();
    const other = await account();
    for (let i = 0; i < 50; i++) expect((await token(victim.email, randomUUID())).ok).toBe(false);
    const locked = await token(victim.email, victim.password);
    expect(locked.ok).toBe(false);
    expect((await token(other.email, other.password)).ok).toBe(true);

    // sin enumeración: bloqueada con la contraseña correcta = contraseña errónea = email inexistente
    const shape = async (res: Response) => {
      const body = (await res.json()) as { error_code?: string; msg?: string };
      return { status: res.status, error_code: body.error_code, msg: body.msg };
    };
    const lockedShape = await shape(locked);
    expect(lockedShape).toEqual(await shape(await token(other.email, randomUUID())));
    expect(lockedShape).toEqual(await shape(await token(`${randomUUID()}@example.test`, randomUUID())));
  });
});
