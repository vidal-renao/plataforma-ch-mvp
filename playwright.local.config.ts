/** E2E con el proveedor predeterminado (parser local): sin envíos y sin coste. */
import { defineConfig } from "@playwright/test";
import base, { abuseEnv } from "./playwright.config";

const PORT = 3219;

export default defineConfig({
  ...base,
  testDir: "tests/e2e-local",
  outputDir: "test-results/local",
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/de/login`,
    reuseExistingServer: false,
    timeout: 600_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL!,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY!,
      ...abuseEnv,
      APP_ORIGIN: `http://localhost:${PORT}`,
      EXTRACTION_PROVIDER: "local-parser",
    },
  },
});
