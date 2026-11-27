/** T3.5 (EARS-SEC-001): idioma del expediente independiente del idioma de la interfaz. */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { readPdfRows } from "../../src/services/extraction/pdf-text";
import de from "../../messages/de.json" with { type: "json" };
import { seedDemoAccount, signIn } from "./helpers";

test("navegar en español y descargar el expediente completo en alemán", async ({ page }) => {
  await signIn(page, await seedDemoAccount());
  await page.goto("/es/export");
  const language = page.getByTestId("export-language");
  await expect(language).toHaveValue("es");
  await language.selectOption("de");
  // la interfaz sigue en español y la exención sigue siendo obligatoria
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByTestId("download-pdf")).toBeDisabled();
  await page.getByTestId("accept-disclaimer").check();

  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-pdf").click()]);
  const rows = await readPdfRows(await readFile(await pdf.path()));
  const text = rows.map((r) => r.text).join(" ");
  expect(text).toContain(de.export.draft_label);
  expect(text).toContain(de.dossier.chronology);
  expect(text).toContain(de.history.values.normalstunden);
  expect(text).not.toContain("BORRADOR");

  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-draft").click()]);
  const content = await readFile(await csv.path(), "utf8");
  expect(content).toContain(de.export.draft_label);
  expect(content).toContain(de.export.disclaimer.slice(0, 30));
});
