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
  expect(content).toContain((await page.getByTestId("disclaimer").innerText()).slice(0, 40));
});
