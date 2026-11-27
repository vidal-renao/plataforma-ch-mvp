/** T2.10: login -> subida -> revisión de la extracción -> confirmación -> filtro -> PDF con exención. */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { createAccount, makePdf, signIn } from "./helpers";

test("flujo completo (EARS-DOC-001/002, FLT-001/002, SEC-001/002)", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/es/documents");
  await expect(page).toHaveURL("/es/login");
  await signIn(page, await createAccount());
  const session = (await page.context().cookies()).filter((c) => c.name.startsWith("sb-"));
  expect(session.length).toBeGreaterThan(0);
  expect(session.every((c) => c.httpOnly)).toBe(true);
  expect((await page.request.get("/es")).headers()["x-frame-options"]).toBe("DENY");

  await page.goto("/es/documents");
  await page.locator('input[name="file"]').setInputFiles({ name: "nomina.pdf", mimeType: "application/pdf", buffer: await makePdf() });
  await page.locator('select[name="doc_type"]').selectOption("lohnabrechnung");
  await page.locator('input[name="employer_name"]').fill("Temporär AG Basel");
  await page.locator('input[name="period_start"]').fill("2026-03-01");
  await page.locator('input[name="period_end"]').fill("2026-03-31");
  await page.getByRole("button", { name: "Subir" }).click();
  await page.getByTestId("document-row").getByRole("link").click();

  await page.getByTestId("extract").click();
  await expect(page.locator('input[name="quantity"]')).toHaveValue("120");
  await page.getByTestId("save-proposal").click();
  await expect(page.getByTestId("entry-row")).toHaveAttribute("data-status", "proposed");
  await page.getByTestId("confirm-entry").click();
  await expect(page.getByTestId("entry-row")).toHaveAttribute("data-status", "confirmed");

  await page.goto("/es");
  await page.getByTestId("filter-employer").selectOption("Temporär AG Basel");
  await page.getByTestId("filter-from").fill("2026-03-01");
  await page.getByTestId("filter-to").fill("2026-03-10");
  await expect(page.getByTestId("total-worked")).toHaveText("120");
  await page.getByTestId("filter-prorate").check();
  await expect(page.getByTestId("total-worked")).toHaveText("60");
  await page.getByTestId("filter-from").fill("2026-04-01");
  await expect(page.getByRole("alert").filter({ hasText: "posterior" })).toBeVisible();
  // sin contrato de misión no se concluye nada afirmativo (EARS-LEG-002)
  await expect(page.getByTestId("layer-interpretation")).toContainText("Pendiente de verificación");

  await page.goto("/es/export");
  const button = page.getByTestId("download-pdf");
  await expect(button).toBeDisabled();
  await page.getByTestId("accept-disclaimer").check();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const pdf = await PDFDocument.load(await readFile(await download.path()));
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);

  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL("/es/login");
  expect(errors).toEqual([]);
});
