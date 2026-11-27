import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { seedDemoAccount, signIn } from "./helpers";

for (const locale of ["de", "en", "es"]) {
  test(`EARS-SEC-002: sin sesión, ${locale} redirige al login`, async ({ page }) => {
    for (const path of [`/${locale}`, `/${locale}/export`]) {
      await page.goto(path);
      await expect(page).toHaveURL(`/${locale}/login`);
      await expect(page.getByTestId("ledger-row")).toHaveCount(0);
    }
  });
}

test("registro, cierre y reinicio de sesión; otra cuenta no ve datos ajenos", async ({ page }) => {
  const other = await seedDemoAccount();
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();

  await page.goto("/es/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[value="signup"]').click();
  await expect(page.getByTestId("sign-out")).toBeVisible();
  await expect(page.getByTestId("ledger-row")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Temporär AG Basel");

  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL("/es/login");
  await page.goto("/es");
  await expect(page).toHaveURL("/es/login");

  await signIn(page, { email, password, id: "" });
  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL("/es/login");
  await signIn(page, other);
  await expect(page.getByTestId("ledger-row")).toHaveCount(5);
});

test("credenciales erróneas: mensaje genérico", async ({ page }) => {
  await page.goto("/es/login");
  await page.locator('input[name="email"]').fill("nadie@example.test");
  await page.locator('input[name="password"]').fill(randomUUID());
  await page.locator('button[value="signin"]').click();
  await expect(page.getByRole("alert").filter({ hasText: "No se pudo acceder" })).toBeVisible();
});
