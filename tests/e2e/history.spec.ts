import { expect, test, type Page } from "@playwright/test";
import { seedDemoAccount, signIn, type Account } from "./helpers";

let account: Account;
test.beforeAll(async () => {
  account = await seedDemoAccount();
});
test.beforeEach(async ({ page }) => {
  await signIn(page, account);
});

async function sumVisible(page: Page, type: string) {
  const rows = page.locator(`[data-testid="ledger-row"][data-type="${type}"][data-status="confirmed"][data-unit="hours"]`);
  const values = await rows.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-quantity"))));
  return values.reduce((a, b) => a + b, 0);
}

async function expectTotalsMatchRows(page: Page) {
  await expect(page.getByTestId("total-worked")).toHaveText(String(await sumVisible(page, "normalstunden")));
  await expect(page.getByTestId("total-ktg")).toHaveText(String(await sumVisible(page, "krankentaggeld")));
}

test("EARS-FLT-001: 3+ filtros combinados y totales iguales a lo visible", async ({ page }) => {
  await page.goto("/es");
  await expect(page.getByTestId("ledger-row")).toHaveCount(5);
  await expectTotalsMatchRows(page);

  await page.getByTestId("filter-employer").selectOption("Temporär AG Basel");
  await page.getByTestId("filter-modality").selectOption("temporal");
  await page.getByTestId("filter-canton").selectOption("BS");
  await page.getByTestId("filter-from").fill("2026-03-01");
  await page.getByTestId("filter-to").fill("2026-03-31");

  await expect(page.getByTestId("ledger-row")).toHaveCount(3);
  await expect(page.getByTestId("total-worked")).toHaveText("112");
  await expect(page.getByTestId("total-ktg")).toHaveText("40");
  await expectTotalsMatchRows(page);

  await page.getByTestId("filter-employer").selectOption("Direkt Handels GmbH");
  await expect(page.getByTestId("ledger-row")).toHaveCount(0);
  await expect(page.getByTestId("total-worked")).toHaveText("0");
});

test("EARS-LEG-005: modalidad desglosada por empleador", async ({ page }) => {
  await page.goto("/es");
  const items = page.getByTestId("employer-modalities").getByRole("listitem");
  await expect(items).toHaveText(["Direkt Handels GmbH: Empleo directo", "Temporär AG Basel: Trabajo temporal (Personalverleih)"]);
});

test("EARS-DOC-003: cuatro capas como secciones separadas", async ({ page }) => {
  await page.goto("/es");
  for (const id of ["layer-facts", "layer-interpretation", "layer-pending", "layer-official"]) {
    await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.locator(`[data-testid="${id}"] [data-testid^="layer-"]`)).toHaveCount(0);
  }
});

for (const locale of ["de", "en", "es"]) {
  test(`locale ${locale} carga sin claves sin traducir`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`/${locale}`);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("body")).not.toContainText(/(history|guidance|export)\.[a-z_]+/);
    expect(errors).toEqual([]);
  });
}
