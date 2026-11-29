/** Sprint Pre-Gate 1: errores limpios del parser y 429 en las rutas reales (build de producción). */
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "../e2e/helpers";
import { PAYSLIP, swissPdf } from "../fixtures/swiss-pdf";

const origin = "http://localhost:3219";
const file = (buffer: Buffer) => ({ file: { name: "x.pdf", mimeType: "application/pdf", buffer } });

test("PDF ilegible: 422 sin detalles; la subida ya guardada no falla", async ({ page }) => {
  await signIn(page, await createAccount());
  const broken = Buffer.from(`%PDF-1.4 basura ${randomUUID()}`);
  const analyzed = await page.request.post("/api/documents/analyze", { headers: { origin }, multipart: file(broken) });
  expect(analyzed.status()).toBe(422);
  expect(await analyzed.json()).toEqual({ error: "invalid_pdf" });

  await page.goto("/es/documents");
  await page.locator('input[name="file"]').setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: broken });
  await expect(page.getByTestId("upload-notice")).toContainText("PDF");
  await page.locator('input[name="employer_name"]').fill("A AG");
  await page.locator('input[name="period_start"]').fill("2026-03-01");
  await page.locator('input[name="period_end"]').fill("2026-03-31");
  await page.locator('select[name="doc_type"]').selectOption("lohnabrechnung");
  await page.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(1);
  await expect(page.getByTestId("upload-notice")).toContainText("PDF");
});

test("a partir de la 11.ª lectura en un minuto: 429 con Retry-After, por usuario", async ({ page, browser, baseURL }) => {
  await signIn(page, await createAccount());
  const multipart = file(Buffer.from(await swissPdf(PAYSLIP)));
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) statuses.push((await page.request.post("/api/documents/analyze", { headers: { origin }, multipart })).status());
  expect(statuses).toEqual([...Array(10).fill(200), 429]);
  const blocked = await page.request.post("/api/documents/analyze", { headers: { origin }, multipart });
  expect(Number(blocked.headers()["retry-after"])).toBeGreaterThan(0);

  const other = await browser.newContext({ baseURL });
  const second = await other.newPage();
  await signIn(second, await createAccount());
  expect((await second.request.post("/api/documents/analyze", { headers: { origin }, multipart })).status()).toBe(200);
  await other.close();
});
