import { execSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";

// Claves del Supabase LOCAL, leídas en cada ejecución. NEXT_PUBLIC_* se incrusta al compilar.
const local = Object.fromEntries(
  [...execSync("npx supabase status -o env", { stdio: ["ignore", "pipe", "ignore"] }).toString().matchAll(/^(\w+)="(.*)"/gm)].map(
    (m) => [m[1]!, m[2]!],
  ),
);
const env = {
  NEXT_PUBLIC_SUPABASE_URL: local.API_URL!,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: local.ANON_KEY!,
  SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY!,
  EXTRACTION_PROVIDER: "mock",
  // Gate 1, bloqueador 2: cabecera de IP de confianza solo para probar el límite de altas (en Vercel, la suya)
  TRUSTED_IP_HEADER: "x-test-client-ip",
};
Object.assign(process.env, env);

const PORT = 3217;

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/de`,
    reuseExistingServer: false,
    env,
    timeout: 600_000,
  },
});
