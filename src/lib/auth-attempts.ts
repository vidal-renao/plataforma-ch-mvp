/**
 * Intentos de inicio de sesión y de petición del enlace de recuperación, con su presupuesto (Gate 1). Separado de
 * las acciones de servidor para poder probarlo: un captcha rechazado por Supabase devuelve la reserva (revisión
 * Opus del captcha, M1); si no, el bloqueo malicioso de una cuenta saldría gratis con tokens falsos.
 */
import { guardReset, guardSignin, type BudgetStore } from "./parser-budget";
import type { AbuseEnv } from "./abuse-config";

/** Resultado de la llamada a Supabase: `code` es el `error_code` de Auth, si lo hay. */
export type AuthCall = () => Promise<{ ok: boolean; code: string | undefined }>;
interface Attempt {
  headers: Headers;
  email: string;
  store?: BudgetStore;
  env?: AbuseEnv;
}

export async function attemptSignin({ signIn, ...a }: Attempt & { signIn: AuthCall }): Promise<"ok" | "captcha" | "failed" | "limited" | "unavailable"> {
  const guard = await guardSignin(a.headers, a.email, a.store, a.env);
  if (guard.status !== "ok") return guard.status;
  const result = await signIn();
  // acceso correcto o captcha rechazado (antes de mirar la cuenta): el intento no cuenta
  if (result.ok || result.code === "captcha_failed") await guard.charge.settle(0);
  if (result.ok) return "ok";
  return result.code === "captcha_failed" ? "captcha" : "failed";
}

export async function attemptReset({ send, ...a }: Attempt & { send: AuthCall }): Promise<"sent" | "captcha" | "limited" | "unavailable"> {
  const guard = await guardReset(a.headers, a.email, a.store, a.env);
  if (guard.status !== "ok") return guard.status;
  const result = await send();
  if (result.code === "captcha_failed") {
    await guard.charge.settle(0);
    return "captcha";
  }
  // cualquier otro error (p. ej. el límite de Supabase, que solo salta si la cuenta existe) se responde como enviado
  if (!result.ok) console.warn("recovery: reset email not sent");
  return "sent";
}
