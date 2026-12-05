import { execSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// Claves del Supabase LOCAL, leídas en cada ejecución. NEXT_PUBLIC_* se incrusta al compilar.
const local = Object.fromEntries(
  [...execSync("npx supabase status -o env", { stdio: ["ignore", "pipe", "ignore"] }).toString().matchAll(/^(\w+)="(.*)"/gm)].map(
    (m) => [m[1]!, m[2]!],
  ),
);
// `next start` es un build de producción: exige la configuración de los límites de abuso (Gate 1, N2). El
// secreto es solo de tests; la cabecera la pone el navegador de los tests (en Vercel, la del proxy).
export const abuseEnv = {
  TRUSTED_IP_HEADER: "x-test-client-ip",
  ABUSE_KEY_SECRET: "e2e-only-abuse-key-secret-0000000000",
  // limpieza de huérfanos de Storage (cron de Vercel)
  CRON_SECRET: "e2e-only-cron-secret-000000000000",
  // claves de PRUEBA de Cloudflare Turnstile (públicas): el widget da un token que siempre pasa
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
};
const PORT = 3217;
const env = {
  APP_ORIGIN: `http://localhost:${PORT}`,
  NEXT_PUBLIC_SUPABASE_URL: local.API_URL!,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: local.ANON_KEY!,
  SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY!,
  EXTRACTION_PROVIDER: "mock",
  ...abuseEnv,
};
// MAILPIT_URL: buzón de Supabase local, para leer el email de recuperación en los tests
Object.assign(process.env, env, { MAILPIT_URL: local.MAILPIT_URL ?? local.INBUCKET_URL });

export default defineConfig({
  testDir: "tests/e2e",
  // una IP de cliente propia de esta ejecución: sin ella el alta desde la interfaz se rechaza (N3)
  use: { baseURL: `http://localhost:${PORT}`, extraHTTPHeaders: { "x-test-client-ip": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/de`,
    reuseExistingServer: false,
    env,
    timeout: 600_000,
  },
});
