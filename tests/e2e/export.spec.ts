import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seedDemoAccount, signIn } from "./helpers";

test("EARS-SEC-001: la descarga está bloqueada hasta aceptar el aviso legal", async ({ page }) => {
  await signIn(page, await seedDemoAccount());
  await page.goto("/es/export");
  const button = page.getByTestId("download-draft");
  const checkbox = page.getByTestId("accept-disclaimer");

  await expect(page.getByTestId("disclaimer")).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await expect(button).toBeDisabled();

  await checkbox.check();
  await expect(button).toBeEnabled();
  await checkbox.uncheck();
  await expect(button).toBeDisabled();

  await checkbox.check();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const content = await readFile(await download.path(), "utf8");
  expect(content).toContain("BORRADOR");

  // PDF real, bloqueado en la interfaz y en el servidor
  const pdfButton = page.getByTestId("download-pdf");
  await checkbox.uncheck();
  await expect(pdfButton).toBeDisabled();
  const origin = "http://localhost:3217";
  for (const data of [{ locale: "es" }, { accepted: false, locale: "es" }, { accepted: "true", locale: "es" }]) {
    expect((await page.request.post("/api/export", { headers: { origin }, data })).status()).toBe(400);
  }
  await checkbox.check();
  const [pdf] = await Promise.all([page.waitForEvent("download"), pdfButton.click()]);
  expect(pdf.suggestedFilename()).toBe("dossier-draft.pdf");
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe("%PDF-");
  expect(content).toContain((await page.getByTestId("disclaimer").innerText()).slice(0, 40));
});
