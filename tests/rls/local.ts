/** Acceso al Supabase LOCAL para tests. Las claves se leen en tiempo de ejecución y no se guardan. */
import { execSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";

const env = Object.fromEntries(
  [...execSync("npx supabase status -o env", { stdio: ["ignore", "pipe", "ignore"] }).toString().matchAll(/^(\w+)="(.*)"/gm)].map(
    (m) => [m[1]!, m[2]!],
  ),
);
export const api = env.API_URL!;
export const anon = env.ANON_KEY!;
export const serviceKey = env.SERVICE_ROLE_KEY!;
export const jwtSecret = env.JWT_SECRET!;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(api)) throw new Error("solo contra Supabase local");

export interface Session {
  token: string;
  id: string;
}

export const call = (path: string, token: string, init: RequestInit = {}) =>
  fetch(`${api}${path}`, {
    ...init,
    headers: { apikey: anon, Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });

/** Token de prueba de Cloudflare Turnstile: con la clave secreta de prueba (Supabase local) siempre pasa. */
/** Nombre de objeto válido en el bucket `documents`: `<sha256>.<ext>` (Gate 1, revisión Opus B2). */
export const objectName = (ext = "pdf") => `${createHash("sha256").update(randomUUID()).digest("hex")}.${ext}`;

export const CAPTCHA = { gotrue_meta_security: { captcha_token: "XXXX.DUMMY.TOKEN.XXXX" } };

export async function signUp(): Promise<Session> {
  // el alta pública está cerrada (Gate 1, M4): la cuenta la crea service_role, como en el servidor
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await call("/auth/v1/admin/users", serviceKey, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!created.ok) throw new Error(`admin create: ${created.status}`);
  const res = await call("/auth/v1/token?grant_type=password", anon, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, ...CAPTCHA }),
  });
  const body = (await res.json()) as { access_token: string; user: { id: string } };
  return { token: body.access_token, id: body.user.id };
}
