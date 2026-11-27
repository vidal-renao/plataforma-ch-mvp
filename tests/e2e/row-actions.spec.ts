/** T3.3 (EARS-DOC-002, FLT-003): acciones por fila en el Historial. */
import { expect, test } from "@playwright/test";
import { seedDemoAccount, signIn } from "./helpers";

test("editar, confirmar, descartar y Storno desde la tabla", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, await seedDemoAccount());
  await page.goto("/es");

  const proposed = page.locator('[data-testid="ledger-row"][data-status="proposed"]');
  await expect(proposed).toHaveCount(1);
  await expect(proposed.getByTestId("row-storno")).toHaveCount(0);
  const worked = page.getByTestId("total-worked");
  const before = Number(await worked.textContent());

  await proposed.getByTestId("row-edit").click();
  const dialog = page.getByTestId("entry-dialog");
  await dialog.locator('input[name="quantity"]').fill("12");
  await dialog.getByTestId("dialog-submit").click();
  await expect(dialog).toBeHidden();
  await expect(proposed).toHaveAttribute("data-quantity", "12");
  await expect(worked).toHaveText(String(before));

  await proposed.getByTestId("row-confirm").click();
  // el documento de origen estaba pendiente: confirmarlo exige archivo o autodeclaración
  await expect(proposed).toHaveCount(0);
  await expect(worked).toHaveText(String(before + 12));

  const original = page.locator('[data-testid="ledger-row"][data-status="confirmed"][data-quantity="120"]');
  await original.getByTestId("row-storno").click();
  await dialog.locator('input[name="quantity"]').fill("4");
  await dialog.locator('input[name="settlement_date"]').fill("2026-06-05");
  await dialog.getByTestId("dialog-submit").click();
  await expect(dialog).toBeHidden();
  const storno = page.locator('[data-testid="ledger-row"][data-quantity="-4"]');
  await expect(storno).toHaveAttribute("data-status", "proposed");
  await expect(worked).toHaveText(String(before + 12));
  await expect(original).toHaveCount(1);
  await storno.getByTestId("row-confirm").click();
  await expect(storno).toHaveAttribute("data-status", "confirmed");
  await expect(worked).toHaveText(String(before + 8));
  await expect(storno.getByTestId("row-storno")).toHaveCount(0);

  await original.getByTestId("row-storno").click();
  await dialog.locator('input[name="quantity"]').fill("2");
  await dialog.locator('input[name="settlement_date"]').fill("2026-06-05");
  await dialog.getByTestId("dialog-submit").click();
  const second = page.locator('[data-testid="ledger-row"][data-quantity="-2"]');
  await second.getByTestId("row-discard").click();
  await expect(second).toHaveCount(0);
  expect(errors).toEqual([]);
});
