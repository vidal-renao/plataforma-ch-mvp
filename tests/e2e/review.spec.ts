/** EARS-DOC-002 (T2.7): revisión en pantalla dividida y confirmación humana explícita. */
import { expect, test } from "@playwright/test";
import { createAccount, makePdf, signIn } from "./helpers";

test("extraer, resaltar, corregir, proponer y confirmar", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, await createAccount());

  await page.goto("/es/documents");
  await page.locator('input[name="file"]').setInputFiles({ name: "nomina.pdf", mimeType: "application/pdf", buffer: await makePdf() });
  await page.locator('input[name="employer_name"]').fill("Por revisar");
  await page.locator('input[name="period_start"]').fill("2026-03-01");
  await page.locator('input[name="period_end"]').fill("2026-03-31");
  await page.locator('select[name="doc_type"]').selectOption("lohnabrechnung");
  await page.getByRole("button", { name: "Subir" }).click();
  await page.getByTestId("document-row").getByRole("link").click();

  // el visor dibuja el PDF
  await expect(page.getByTestId("viewer-canvas")).toHaveAttribute("data-rendered", "true");
  await expect(page.getByTestId("highlight")).toHaveCount(0);

  // proveedor simulado: nada sale del sistema, no se pide consentimiento
  await expect(page.getByTestId("extraction-consent")).toHaveCount(0);
  await page.getByTestId("extract").click();
  await expect(page.locator('input[name="quantity"]')).toHaveValue("120");
  await expect(page.getByTestId("confidence-quantity")).toContainText("76");
  await page.locator('input[name="quantity"]').hover();
  await expect(page.getByTestId("highlight")).toHaveCount(1);
  await expect(page.getByTestId("highlight")).toHaveAttribute("data-field", "quantity");

  // extraer no crea nada
  await expect(page.getByTestId("entry-row")).toHaveCount(0);

  await page.locator('input[name="quantity"]').fill("118");
  await page.getByTestId("save-proposal").click();
  await expect(page.getByTestId("entry-row")).toHaveAttribute("data-status", "proposed");
  await page.getByTestId("save-proposal").click();
  await expect(page.getByRole("alert").filter({ hasText: "ya existe" })).toBeVisible();
  await expect(page.getByTestId("entry-row")).toHaveCount(1);

  // un apunte propuesto no suma
  await page.goto("/es");
  await expect(page.getByTestId("total-worked")).toHaveText("0");

  await page.goBack();
  await page.getByTestId("confirm-entry").click();
  await expect(page.getByTestId("entry-row")).toHaveAttribute("data-status", "confirmed");
  await expect(page.getByTestId("document-status")).toHaveAttribute("data-status", "document_backed");

  await page.goto("/es");
  await expect(page.getByTestId("total-worked")).toHaveText("118");
  await expect(page.locator("body")).toContainText("Temporär AG Basel");
  expect(errors).toEqual([]);
});
