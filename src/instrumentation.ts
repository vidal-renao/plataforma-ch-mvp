/**
 * Al arrancar el servidor (despliegues y builds de producción): sin la configuración de los límites de abuso, sin
 * `APP_ORIGIN` (destino del enlace de recuperación) o con el alta pública de Supabase abierta, no se sirve nada.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { abuseConfigError, signupClosedError, startupChecksRequired } = await import("./lib/abuse-config");
  const { appOriginError } = await import("./lib/supabase/recovery");
  if (!startupChecksRequired(process.env)) return;
  const error =
    abuseConfigError(process.env) ??
    appOriginError(process.env) ??
    (await signupClosedError(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""));
  if (error) throw new Error(error);
}
