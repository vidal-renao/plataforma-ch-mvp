/** Acceso al Supabase LOCAL para tests. Las claves se leen en tiempo de ejecución y no se guardan. */
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";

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

export async function signUp(): Promise<Session> {
  const res = await call("/auth/v1/signup", anon, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, password: randomUUID() }),
  });
  const body = (await res.json()) as { access_token: string; user: { id: string } };
  return { token: body.access_token, id: body.user.id };
}
