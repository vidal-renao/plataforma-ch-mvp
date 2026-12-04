/**
 * Configuración obligatoria de los límites de abuso fuera del desarrollo local (Gate 1, bloqueador 2). Sin cabecera
 * de IP de confianza los límites por IP, subred y altas desaparecerían en silencio; sin secreto propio la
 * seudonimización dependería de la clave service_role. Se exige en cualquier despliegue de Vercel (producción y
 * previews: comparten base) y en cualquier build de producción (`next start`); se comprueba al arrancar
 * (`instrumentation.ts`) y en cada petición. Solo `next dev` y los tests unitarios quedan fuera.
 */
export type AbuseEnv = Readonly<Record<string, string | undefined>>;

const deployed = (env: AbuseEnv) => !!env.VERCEL_ENV || env.NODE_ENV === "production";

export function abuseConfigError(env: AbuseEnv): string | null {
  if (!deployed(env)) return null;
  if (!env.TRUSTED_IP_HEADER) return "TRUSTED_IP_HEADER is required outside local development";
  if (!env.ABUSE_KEY_SECRET || env.ABUSE_KEY_SECRET.length < 32) return "ABUSE_KEY_SECRET (>= 32 chars) is required outside local development";
  return null;
}

/** Secreto HMAC: propio; solo en desarrollo, la clave service_role como respaldo. */
export function abuseSecret(env: AbuseEnv): string {
  const value = env.ABUSE_KEY_SECRET || (deployed(env) ? undefined : env.SUPABASE_SERVICE_ROLE_KEY);
  if (!value) throw new Error("abuse key secret is not configured");
  return value;
}

/** Hace falta comprobarlo al arrancar (despliegues y builds de producción). */
export const startupChecksRequired = deployed;

/**
 * N1: el límite de altas solo sirve si el alta pública de Supabase está cerrada (si no, basta llamar a
 * `/auth/v1/signup` con la clave anon). Sin una respuesta clara de Supabase, error: se prefiere no arrancar.
 */
export async function signupClosedError(url: string, anonKey: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(`${url}/auth/v1/settings`, { headers: { apikey: anonKey }, signal: AbortSignal.timeout(5_000) });
    const settings = (res.ok ? await res.json() : null) as { disable_signup?: unknown } | null;
    if (settings?.disable_signup === true) return null;
    return "Supabase public signup must be disabled (Auth > Sign In / Providers > Allow new users to sign up = off)";
  } catch {
    return "Supabase public signup could not be checked";
  }
}
