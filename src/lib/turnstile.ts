/**
 * Gate 1: captcha con Cloudflare Turnstile (decisión del propietario, 2026-12-04). Supabase Auth lo exige en sus
 * endpoints públicos (inicio de sesión, recuperación), que también se pueden llamar sin pasar por la app. El
 * registro crea la cuenta con la API de administración (sin captcha), así que el servidor lo comprueba antes.
 * Fuera de `next dev` son obligatorias las dos claves; en Vercel, nunca las de prueba de Cloudflare.
 */
export const TURNSTILE_TEST_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
/** Campo que el widget añade al formulario. */
export const TURNSTILE_FIELD = "cf-turnstile-response";
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

type Env = Readonly<Record<string, string | undefined>>;
const deployed = (env: Env) => !!env.VERCEL_ENV || env.NODE_ENV === "production";
// claves de prueba documentadas por Cloudflare: 1x... (pasa), 2x... (falla), 3x... (desafío)
const testKey = (key: string) => /^[123]x0{10,}/.test(key);

export function turnstileConfigError(env: Env): string | null {
  if (!deployed(env)) return null;
  if (!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return "NEXT_PUBLIC_TURNSTILE_SITE_KEY is required outside local development";
  if (!env.TURNSTILE_SECRET_KEY) return "TURNSTILE_SECRET_KEY is required outside local development";
  // en cualquier entorno de Vercel (una preview puede apuntar a la base productiva); solo `next start` local (E2E)
  if (env.VERCEL_ENV && (testKey(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) || testKey(env.TURNSTILE_SECRET_KEY))) {
    return "Turnstile test keys are not allowed in production";
  }
  return null;
}

/** Comprueba un token con Cloudflare. Cerrado: solo `true` si Cloudflare responde `success: true`. */
export async function verifyTurnstile(
  token: string,
  { secret = process.env.TURNSTILE_SECRET_KEY ?? "", remoteip, fetchImpl = fetch }: { secret?: string; remoteip?: string | null; fetchImpl?: typeof fetch } = {},
): Promise<boolean> {
  if (!token || !secret) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteip) body.set("remoteip", remoteip);
    const res = await fetchImpl(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return false;
    return ((await res.json()) as { success?: unknown }).success === true;
  } catch {
    return false;
  }
}

/**
 * Sonda al arrancar (revisión Opus, M2): las variables de Vercel no dicen nada de la configuración de Supabase.
 * Sin token, Supabase debe responder `captcha_failed` (si no, Bot protection está apagado); en producción, también
 * con el token de prueba (si no, su secreta es la de prueba, que acepta cualquier token). El captcha se comprueba
 * antes de buscar la cuenta: la sonda no toca ninguna cuenta ni el hook.
 */
export async function captchaEnforcedError(url: string, anonKey: string, production: boolean, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const probe = async (token?: string) => {
    const res = await fetchImpl(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "captcha-probe@invalid.invalid",
        password: "captcha-probe-0000",
        ...(token ? { gotrue_meta_security: { captcha_token: token } } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return ((await res.json()) as { error_code?: unknown }).error_code;
  };
  try {
    if ((await probe()) !== "captcha_failed") return "Supabase Auth does not enforce the captcha (enable Bot protection with Turnstile)";
    if (production && (await probe(TURNSTILE_TEST_TOKEN)) !== "captcha_failed") return "Supabase Auth accepts the Turnstile test token (test secret configured)";
    return null;
  } catch {
    return "Supabase captcha enforcement could not be checked";
  }
}
