/**
 * Configuración obligatoria de los límites de abuso en producción (Gate 1, bloqueador 2). Sin cabecera de IP de
 * confianza los límites por IP, subred y altas desaparecerían en silencio; sin secreto propio la seudonimización
 * dependería de la clave service_role. Se comprueba al arrancar (`instrumentation.ts`) y en cada petición.
 */
export type AbuseEnv = Readonly<Record<string, string | undefined>>;

const production = (env: AbuseEnv) => env.VERCEL_ENV === "production";

export function abuseConfigError(env: AbuseEnv): string | null {
  if (!production(env)) return null;
  if (!env.TRUSTED_IP_HEADER) return "TRUSTED_IP_HEADER is required in production";
  if (!env.ABUSE_KEY_SECRET || env.ABUSE_KEY_SECRET.length < 32) return "ABUSE_KEY_SECRET (>= 32 chars) is required in production";
  return null;
}

/** Secreto HMAC: propio; fuera de producción, la clave service_role como respaldo. */
export function abuseSecret(env: AbuseEnv): string {
  const value = env.ABUSE_KEY_SECRET || (production(env) ? undefined : env.SUPABASE_SERVICE_ROLE_KEY);
  if (!value) throw new Error("abuse key secret is not configured");
  return value;
}
