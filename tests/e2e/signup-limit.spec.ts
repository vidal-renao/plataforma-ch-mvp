/** Gate 1, bloqueador 2: límite de altas por IP en la acción real (build de producción, alta solo en el servidor). */
import { randomInt, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { SIGNUP_BUDGET } from "../../src/lib/parser-budget";
import { captchaReady } from "./helpers";

test("a partir del 6.º alta desde la misma IP: mensaje de límite y sin cuenta nueva", async ({ browser, baseURL }) => {
  // IP y subred propias de esta ejecución: no comparte presupuesto con otros tests
  const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  const outcomes: string[] = [];
  for (let i = 0; i <= SIGNUP_BUDGET.ip; i++) {
    const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-test-client-ip": ip } });
    const page = await context.newPage();
    await page.goto("/es/login");
    await page.locator('input[name="email"]').fill(`${randomUUID()}@example.test`);
    await page.locator('input[name="password"]').fill(randomUUID());
    await captchaReady(page);
    await page.locator('button[value="signup"]').click();
    const signedIn = page.getByRole("status").filter({ hasText: "Cuenta creada" });
    const limited = page.getByRole("alert").filter({ hasText: "Demasiadas cuentas nuevas" });
    await expect(signedIn.or(limited)).toBeVisible();
    outcomes.push((await signedIn.isVisible()) ? "ok" : "limited");
    await context.close();
  }
  expect(outcomes).toEqual([...Array(SIGNUP_BUDGET.ip).fill("ok"), "limited"]);
});
