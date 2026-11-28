/** T3.7–T3.9 (EARS-DOC-001/002, LEG-002): indefinido, herencia, confirmación masiva y cruce sin selector. */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "../e2e/helpers";
import { WEEKLY_CONTRACT, WEEKLY_PAYSLIP, TABLE_CONTRACT } from "../fixtures/swiss-gav";
import { swissPdf, type Row } from "../fixtures/swiss-pdf";

async function choose(page: Page, rows: Row[]) {
  const buffer = Buffer.from(await swissPdf([...rows, `Ref. ${randomUUID()}`], { size: 8, step: 20 }));
  await page.locator('input[name="file"]').setInputFiles({ name: "doc.pdf", mimeType: "application/pdf", buffer });
}

const CONTRACT = WEEKLY_CONTRACT.map((row) => (Array.isArray(row) && row[0] === "Einsatzbeginn:" ? ["Einsatzbeginn:", "01.08.2025"] : row));

test("contrato indefinido, nómina de varias semanas confirmada de una vez y cruce automático", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, await createAccount());
  await page.goto("/es/documents");

  await choose(page, CONTRACT);
  await expect(page.locator('input[name="open_ended"]')).toBeChecked();
  await expect(page.locator('input[name="period_end"]')).toBeDisabled();
  await expect(page.locator('input[name="employer_address"]')).toHaveValue("Mustergasse 2, 9999 Musterdorf");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(1);
  await expect(page.getByTestId("document-row")).toContainText("2025-08-01 – ∞");
  await page.getByTestId("document-row").getByRole("link").click();
  await page.getByTestId("confirm-document").click();
  await expect(page.getByTestId("document-status")).toHaveAttribute("data-status", "document_backed");

  // un contrato de otro empleador: habría algo que ofrecer en el selector manual
  await page.goto("/es/documents");
  await choose(page, TABLE_CONTRACT);
  await expect(page.locator('input[name="employer_name"]')).toHaveValue("Beispiel Stellenbüro GmbH");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(2);

  await choose(page, WEEKLY_PAYSLIP);
  await expect(page.locator('select[name="doc_type"]')).toHaveValue("lohnabrechnung");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("upload-notice")).toContainText("Propuestas creadas: 8");
  await page.getByTestId("document-row").filter({ hasText: "Nómina" }).getByRole("link").click();

  await expect(page.getByTestId("linked-contract")).toHaveAttribute("data-origin", "auto");
  await expect(page.getByTestId("link-select")).toHaveCount(0);
  await expect(page.locator('input[name="target_company"]')).toHaveValue("Muster Bau AG");
  await expect(page.getByTestId("detected-line")).toHaveCount(8);
  await page.getByTestId("confirm-all").click();
  await expect(page.locator('[data-testid="entry-row"][data-status="confirmed"]')).toHaveCount(8);
  await expect(page.getByTestId("entry-row")).toHaveCount(8);
  await expect(page.getByTestId("confirm-all")).toHaveCount(0);

  await page.goto("/es");
  await expect(page.getByTestId("total-worked")).toHaveText("48");
  await page.getByTestId("filter-target").selectOption("Muster Bau AG");
  await expect(page.getByTestId("ledger-row")).toHaveCount(8);
  expect(errors).toEqual([]);
});
