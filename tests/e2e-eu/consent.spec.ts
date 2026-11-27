/** EARS-SEC-002: con `bedrock-eu` configurado, nada se envía sin consentimiento explícito. */
import { expect, test, type Page } from "@playwright/test";
import { createAccount, makePdf, signIn } from "../e2e/helpers";

const origin = "http://localhost:3218";

async function uploadAndOpen(page: Page, docType: string) {
  await page.goto("/es/documents");
  await page.locator('input[name="file"]').setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: await makePdf() });
  await page.locator('select[name="doc_type"]').selectOption(docType);
  await page.locator('input[name="employer_name"]').fill(`AG ${docType}`);
  await page.locator('input[name="period_start"]').fill("2026-03-01");
  await page.locator('input[name="period_end"]').fill("2026-03-31");
  await page.getByRole("button", { name: "Subir" }).click();
  await page.getByRole("link", { name: new RegExp(`AG ${docType}`) }).click();
  await expect(page.getByTestId("viewer-canvas")).toHaveAttribute("data-rendered", "true");
  return page.url().split("/").at(-1)!;
}

const consentRows = async (token: string) =>
  (
    await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/extraction_consents?select=id`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${token}` },
    })
  ).json();

test("casilla de consentimiento: obligatoria, por envío y comprobada en el servidor", async ({ page }) => {
  const account = await createAccount();
  await signIn(page, account);
  const id = await uploadAndOpen(page, "lohnabrechnung");

  const box = page.getByTestId("extraction-consent");
  const button = page.getByTestId("extract");
  await expect(box).not.toBeChecked();
  await expect(button).toBeDisabled();
  await expect(page.locator("body")).toContainText("eu-central-1");

  // mock de red: la petición no llega al servidor, así que nada puede salir hacia AWS
  const sent: unknown[] = [];
  await page.route("**/api/documents/*/extract", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        provider: "bedrock-eu",
        fields: [{ field_name: "quantity", value: 77, confidence: 0.5, page: 1, bounding_box: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 } }],
      },
    });
  });
  await box.check();
  await expect(button).toBeEnabled();
  await box.uncheck();
  await expect(button).toBeDisabled();
  expect(sent).toEqual([]);

  await box.check();
  await button.click();
  await expect(page.locator('input[name="quantity"]')).toHaveValue("77");
  expect(sent).toEqual([{ consent: "bedrock-eu-frankfurt-v1" }]);
  await expect(box).not.toBeChecked();
  await expect(button).toBeDisabled();

  // servidor real (page.request no pasa por page.route): sin consentimiento vigente se rechaza antes de enviar
  for (const data of [{}, { consent: true }, { consent: "bedrock-eu-frankfurt-v0" }]) {
    const res = await page.request.post(`/api/documents/${id}/extract`, { headers: { origin }, data });
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: "consent_required" });
  }
  // ni con consentimiento válido: el enrutado desde Frankfurt no está confirmado
  const valid = await page.request.post(`/api/documents/${id}/extract`, { headers: { origin }, data: { consent: "bedrock-eu-frankfurt-v1" } });
  expect(valid.status()).toBe(502);
  expect(await consentRows(account.token)).toEqual([]);
});

test("certificado médico: sin casilla, y ni con consentimiento se registra o envía", async ({ page }) => {
  const account = await createAccount();
  await signIn(page, account);
  const id = await uploadAndOpen(page, "arztzeugnis");
  await expect(page.getByTestId("extraction-consent")).toHaveCount(0);
  await expect(page.getByTestId("extract")).toBeDisabled();

  const res = await page.request.post(`/api/documents/${id}/extract`, { headers: { origin }, data: { consent: "bedrock-eu-frankfurt-v1" } });
  expect(res.status()).toBe(422);
  expect(await consentRows(account.token)).toEqual([]);
});
