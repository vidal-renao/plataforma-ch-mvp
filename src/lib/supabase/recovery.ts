/**
 * Gate 1: recuperación de contraseña. En la app, solo una sesión abierta HACE POCO por el enlace del email (`amr`
 * con `otp`/`recovery`) puede fijar otra contraseña: una sesión robada de un inicio de sesión normal (`password`)
 * no. OJO: es un control de la app; quien tenga un access token puede llamar a `PUT /auth/v1/user` directamente
 * (riesgo residual documentado en `decisions-phase-3.md`; `secure_password_change` lo acota a sesiones antiguas).
 */
import { routing } from "@/i18n/routing";

export const RECOVERY_MAX_AGE_S = 15 * 60;

export function isRecentRecovery(amr: unknown, nowS: number = Math.floor(Date.now() / 1000)): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    return (method === "otp" || method === "recovery") && typeof timestamp === "number" && timestamp <= nowS && nowS - timestamp <= RECOVERY_MAX_AGE_S;
  });
}

/** Idioma de la redirección tras el enlace: solo uno conocido (nunca una URL). */
export function safeRecoveryLocale(value: string | null): (typeof routing.locales)[number] {
  return routing.locales.find((l) => l === value) ?? routing.defaultLocale;
}

type Env = Readonly<Record<string, string | undefined>>;
const deployed = (env: Env) => !!env.VERCEL_ENV || env.NODE_ENV === "production";

function origin(value: string | null | undefined): string | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  return (url.protocol === "https:" || url.protocol === "http:") && (url.pathname === "/" || url.pathname === "") && !url.search ? url.origin : null;
}

/** Fuera de `next dev`, el destino del enlace es fijo (`APP_ORIGIN`): nunca de cabeceras de la petición. */
export function appOriginError(env: Env): string | null {
  if (!deployed(env)) return null;
  return origin(env.APP_ORIGIN) ? null : "APP_ORIGIN (https://domain, no path) is required outside local development";
}

export function recoveryRedirect(env: Env, originHeader: string | null, locale: string): string | null {
  const base = deployed(env) ? origin(env.APP_ORIGIN) : origin(originHeader);
  return base ? `${base}/api/auth/callback?locale=${locale}` : null;
}
