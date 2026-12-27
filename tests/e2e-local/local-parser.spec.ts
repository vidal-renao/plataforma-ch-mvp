/** T3.1/T3.2 (EARS-DOC-001/002, LEG-002): subida con lectura local, propuestas multi-línea y cruce contractual. */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "../e2e/helpers";
import { EINSATZVERTRAG, PAYSLIP, swissPdf, type Row } from "../fixtures/swiss-pdf";

async function choose(page: Page, rows: Row[]) {
  const buffer = Buffer.from(await swissPdf([...rows, `Ref. ${randomUUID()}`]));
  await page.locator('input[name="file"]').setInputFiles({ name: "doc.pdf", mimeType: "application/pdf", buffer });
}

test("pre-rellena, propone todas las líneas y cruza el contrato subido después", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, await createAccount());
  await page.goto("/es/documents");

  await choose(page, PAYSLIP);
  await expect(page.locator('input[name="employer_name"]')).toHaveValue("Temporär AG Basel");
  await expect(page.locator('select[name="doc_type"]')).toHaveValue("lohnabrechnung");
  await expect(page.locator('input[name="target_company"]')).toHaveValue("Pharma Logistik BS");
  await expect(page.locator('input[name="period_start"]')).toHaveValue("2026-03-01");
  await expect(page.locator('input[name="period_end"]')).toHaveValue("2026-03-31");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("upload-notice")).toContainText("Propuestas creadas: 4");

  // nada suma sin confirmación humana
  await page.goto("/es");
  await expect(page.getByTestId("ledger-row")).toHaveCount(4);
  await expect(page.getByTestId("total-worked")).toHaveText("0");

  await page.goto("/es/documents");
  await page.getByTestId("document-row").getByRole("link").click();
  await expect(page.getByTestId("entry-row")).toHaveCount(4);
  await expect(page.getByTestId("detected-line")).toHaveCount(4);
  // lo que "confirmar todas" guardará en el documento está a la vista aunque el formulario esté plegado
  await expect(page.getByTestId("manual-entry")).not.toHaveAttribute("open", "");
  const summary = page.getByTestId("metadata-summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("Pharma Logistik BS");
  await expect(summary).toContainText("01.03.2026 – 31.03.2026");
  await expect(page.getByTestId("extraction-consent")).toHaveCount(0);
  await page.getByTestId("detected-line").nth(1).getByRole("button").click();
  await expect(page.locator('input[name="quantity"]')).toHaveValue("40");
  await expect(page.locator('select[name="entry_type"]')).toHaveValue("krankentaggeld");
  await expect(page.getByTestId("highlight")).toHaveCount(1);
  await expect(page.getByTestId("linked-contract")).toHaveCount(0);
  const payslip = page.url();

  await page.goto("/es/documents");
  await choose(page, EINSATZVERTRAG);
  await expect(page.locator('select[name="doc_type"]')).toHaveValue("einsatzvertrag");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(2);
  await page.getByTestId("document-row").filter({ hasText: "Einsatzvertrag" }).getByRole("link").click();
  await page.getByTestId("confirm-document").click();
  await expect(page.getByTestId("document-status")).toHaveAttribute("data-status", "document_backed");

  await page.goto(payslip);
  await expect(page.getByTestId("linked-contract")).toHaveAttribute("data-origin", "auto");
  await page.goto("/es");
  await page.getByTestId("filter-contract").selectOption("einsatzvertrag");
  await expect(page.getByTestId("ledger-row")).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("lo que escribe la persona no lo pisa el análisis; vínculo manual sobre documento confirmado", async ({ page }) => {
  await signIn(page, await createAccount());
  await page.goto("/es/documents");
  await page.locator('input[name="employer_name"]').fill("Mi nombre");
  await choose(page, PAYSLIP);
  await expect(page.getByTestId("upload-notice")).toBeVisible();
  await expect(page.locator('input[name="employer_name"]')).toHaveValue("Mi nombre");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(1);

  await choose(page, EINSATZVERTRAG);
  await expect(page.locator('input[name="employer_name"]')).toHaveValue("Temporär AG Basel");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(2);

  await page.getByTestId("document-row").filter({ hasText: "Mi nombre" }).getByRole("link").click();
  await page.getByTestId("confirm-document").click();
  await expect(page.getByTestId("document-status")).toHaveAttribute("data-status", "document_backed");
  await expect(page.getByTestId("linked-contract")).toHaveCount(0);
  const options = page.getByTestId("link-select").locator("option");
  await page.getByTestId("link-select").selectOption((await options.nth(1).getAttribute("value"))!);
  await page.getByTestId("link-add").click();
  await expect(page.getByTestId("linked-contract")).toHaveAttribute("data-origin", "manual");
});

test("analyze exige sesión y origen propio, y no guarda nada", async ({ page, request }) => {
  const multipart = { file: { name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from(await swissPdf(PAYSLIP)) } };
  const origin = "http://localhost:3219";
  expect((await request.post("/api/documents/analyze", { headers: { origin }, multipart })).status()).toBe(401);
  await signIn(page, await createAccount());
  expect((await page.request.post("/api/documents/analyze", { headers: { origin: "https://evil.test" }, multipart })).status()).toBe(403);
  const ok = await page.request.post("/api/documents/analyze", { headers: { origin }, multipart });
  expect(((await ok.json()) as { lines: unknown[] }).lines).toHaveLength(4);
  await page.goto("/es/documents");
  await expect(page.getByTestId("document-row")).toHaveCount(0);
});
