/** T3.6: jerarquía visual, insignias de estado y diseño responsivo en de/en/es. */
import { expect, test } from "@playwright/test";
import { seedDemoAccount, signIn, type Account } from "./helpers";

let account: Account;
test.beforeAll(async () => {
  account = await seedDemoAccount();
});

for (const locale of ["de", "en", "es"]) {
  test(`${locale}: sin desbordamiento horizontal a 375 px`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await signIn(page, account, locale);
    await page.goto(`/${locale}/documents`);
    const detail = (await page.getByTestId("document-row").first().getByRole("link").getAttribute("href"))!;
    for (const path of [`/${locale}`, `/${locale}/documents`, detail, `/${locale}/profile`, `/${locale}/export`]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
}

test("navegación con página activa, cambio de idioma sin perder la página e insignias por estado", async ({ page }) => {
  await signIn(page, account);
  await page.goto("/es/export");
  const nav = page.getByRole("navigation").first();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Exportar");
  await nav.getByRole("link", { name: "DE", exact: true }).click();
  await expect(page).toHaveURL("/de/export");

  await page.goto("/es");
  const badge = (status: string) => page.locator(`[data-testid="ledger-row"][data-status="${status}"] .badge`).first();
  await expect(badge("confirmed")).toHaveClass(/badge-ok/);
  await expect(badge("proposed")).toHaveClass(/badge-warn/);
});
