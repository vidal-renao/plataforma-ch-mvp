/** Gate 1 (EARS-SEC-002): límite de intentos de inicio de sesión por IP en la acción real (build de producción). */
import { randomInt, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { SIGNIN_BUDGET } from "../../src/lib/parser-budget";
import { captchaReady, createAccount } from "./helpers";

test("a partir del intento fallido 21 desde la misma IP: mensaje de límite, también con la contraseña correcta", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const account = await createAccount();
  // IP propia de esta ejecución: no comparte presupuesto con otros tests
  const ip = `172.16.${randomInt(256)}.${randomInt(1, 255)}`;
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-test-client-ip": ip } });
  const page = await context.newPage();
  const attempt = async (email: string, password: string) => {
    await page.goto("/es/login");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await captchaReady(page);
    await page.locator('button[value="signin"]').click();
    // filtrado por texto: Next.js tiene además un anunciador de rutas vacío con role="alert"
    const alert = page.getByRole("alert").filter({ hasText: /No se pudo acceder|Demasiados intentos/ });
    await expect(alert).toBeVisible();
    return (await alert.textContent()) ?? "";
  };
  for (let i = 0; i < SIGNIN_BUDGET.ip; i++) expect(await attempt(`${randomUUID()}@example.test`, randomUUID())).toContain("No se pudo acceder");
  expect(await attempt(`${randomUUID()}@example.test`, randomUUID())).toContain("Demasiados intentos");
  // con la IP agotada ni siquiera la contraseña correcta entra: no se consulta a Supabase
  expect(await attempt(account.email, account.password)).toContain("Demasiados intentos");
  await context.close();
});
