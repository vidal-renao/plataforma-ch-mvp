/** T3.4 (EARS-LEG-003): registrar y actualizar el permiso actualiza al instante la evaluación. */
import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./helpers";

test("alta, actualización y evaluación del permiso", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/es/profile");
  await expect(page).toHaveURL("/es/login");
  await signIn(page, await createAccount());
  await page.goto("/es/profile");

  const pending = page.getByTestId("layer-pending");
  await expect(pending).toContainText("Sin permiso de residencia registrado");
  await page.locator('select[name="permit_type"]').selectOption("B");
  await page.locator('select[name="nationality_group"]').selectOption("THIRD_COUNTRY");
  await page.locator('input[name="valid_until"]').fill("2024-01-31");
  await page.getByTestId("permit-save").click();
  await expect(page.getByTestId("permit-saved")).toBeVisible();
  await expect(pending).not.toContainText("Sin permiso de residencia registrado");
  await expect(pending).toContainText("El permiso consta como caducado");
  await expect(page.getByTestId("layer-interpretation")).toContainText("Pendiente de verificación");

  await page.locator('select[name="permit_type"]').selectOption("C");
  await page.locator('select[name="nationality_group"]').selectOption("EU_EFTA");
  await page.locator('input[name="valid_until"]').fill("2030-01-31");
  await page.getByTestId("permit-save").click();
  await expect(pending).not.toContainText("El permiso consta como caducado");

  await page.reload();
  await expect(page.locator('select[name="permit_type"]')).toHaveValue("C");
  await page.goto("/es");
  await page.getByTestId("filter-permit").selectOption("C");
  await expect(page.getByTestId("layer-pending")).toContainText("Copia del reverso del permiso");
  expect(errors).toEqual([]);
});

for (const locale of ["de", "en", "es"]) {
  test(`perfil en ${locale} sin claves sin traducir`, async ({ page }) => {
    await signIn(page, await createAccount(), locale);
    await page.goto(`/${locale}/profile`);
    await expect(page.getByTestId("permit-save")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/(profile|guidance)\.[a-z_]+/);
  });
}
