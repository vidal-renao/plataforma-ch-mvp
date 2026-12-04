/**
 * E2E con el proveedor europeo CONFIGURADO. Nunca llama a AWS: el navegador intercepta la respuesta de
 * extracción, las peticiones directas van sin consentimiento y el servidor arranca sin credenciales.
 */
import { defineConfig } from "@playwright/test";
import base, { abuseEnv } from "./playwright.config";

const PORT = 3218;
const nowhere = "./no-aws-credentials";

export default defineConfig({
  ...base,
  testDir: "tests/e2e-eu",
  outputDir: "test-results/eu",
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
      EXTRACTION_PROVIDER: "bedrock-eu",
      EXTRACTION_REGION: "eu-west-1",
      EXTRACTION_MODEL: "",
      AWS_ACCESS_KEY_ID: "",
      AWS_SECRET_ACCESS_KEY: "",
      AWS_SESSION_TOKEN: "",
      AWS_BEARER_TOKEN_BEDROCK: "",
      AWS_WEB_IDENTITY_TOKEN_FILE: "",
      AWS_ROLE_ARN: "",
      AWS_CONTAINER_CREDENTIALS_FULL_URI: "",
      AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "",
      AWS_PROFILE: "",
      AWS_SHARED_CREDENTIALS_FILE: nowhere,
      AWS_CONFIG_FILE: nowhere,
      AWS_EC2_METADATA_DISABLED: "true",
    },
  },
});
