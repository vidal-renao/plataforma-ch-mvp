/** EARS-DOC-002: pantalla de revisión legible, sin formulario precargado sobre lo ya propuesto. Versión visible. */
import { expect, test } from "@playwright/test";
import { createAccount, directUpload, signIn } from "./helpers";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

test("pie con copyright y versión en todos los idiomas, también sin sesión", async ({ page }) => {
  for (const locale of ["es", "de", "en"]) {
    await page.goto(`/${locale}/login`);
    await expect(page.getByTestId("app-footer")).toHaveText(`© 2026 Vidal Ecosystem · v${version}`);
  }
});

test("con apuntes ya creados el formulario manual está plegado y cada apunte muestra importe y fecha de nómina", async ({ page }) => {
  await signIn(page, await createAccount());
  const res = await directUpload(
    page.request,
    `%PDF-1.4 ${Date.now()}`,
    { doc_type: "lohnabrechnung", employer_name: "Orden AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31" },
    { headers: { origin: "http://localhost:3217" } },
  );
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/es/documents/${id}`);

  // sin apuntes, el formulario es la vía de entrada: abierto
  const manual = page.getByTestId("manual-entry");
  await expect(manual).toHaveAttribute("open", "");
  await page.locator('select[name="entry_type"]').selectOption("normalstunden");
  await page.locator('input[name="accrual_start"]').fill("2026-03-01");
  await page.locator('input[name="accrual_end"]').fill("2026-03-20");
  await page.locator('input[name="settlement_date"]').fill("2026-04-05");
  await page.locator('input[name="quantity"]').fill("120");
  await page.locator('select[name="unit"]').selectOption("hours");
  await page.locator('input[name="amount_chf"]').fill("4200");
  await page.getByTestId("save-proposal").click();

  const row = page.getByTestId("entry-row");
  await expect(row).toContainText("01.03.2026 – 20.03.2026");
  await expect(row).toContainText("CHF 4'200.00");
  await expect(row).toContainText("05.04.2026");

  await page.reload();
  await expect(manual).not.toHaveAttribute("open", "");
  await expect(page.locator('input[name="quantity"]')).toBeHidden();
  await manual.locator("summary").click();
  await expect(page.locator('input[name="quantity"]')).toBeVisible();
});
