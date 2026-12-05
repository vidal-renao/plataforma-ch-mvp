/**
 * Al arrancar el servidor (despliegues y builds de producción): sin la configuración de los límites de abuso, sin
 * `APP_ORIGIN` (destino del enlace de recuperación), de las claves del captcha o de `CRON_SECRET` (limpieza de Storage), con el alta pública de Supabase
 * abierta o sin que Supabase exija el captcha, no se sirve nada.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { abuseConfigError, signupClosedError, startupChecksRequired } = await import("./lib/abuse-config");
  const { appOriginError } = await import("./lib/supabase/recovery");
  const { captchaEnforcedError, turnstileConfigError } = await import("./lib/turnstile");
  const { cronConfigError } = await import("./lib/cron-config");
  if (!startupChecksRequired(process.env)) return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const error =
    abuseConfigError(process.env) ??
    appOriginError(process.env) ??
    turnstileConfigError(process.env) ??
    cronConfigError(process.env) ??
    (await signupClosedError(url, anonKey)) ??
    (await captchaEnforcedError(url, anonKey, process.env.VERCEL_ENV === "production"));
  if (error) throw new Error(error);
}
