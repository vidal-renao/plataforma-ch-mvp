/** EARS-DOC-001 (T2.5): endpoint real de subida y confirmación. */
import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createAccount, signIn } from "./helpers";

const origin = "http://localhost:3217";
const fields = { doc_type: "lohnabrechnung", employer_name: "Test AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31" };
const upload = (request: APIRequestContext, body: string, name = "x.pdf", headers: Record<string, string> = { origin }) =>
  request.post("/api/documents", {
    headers,
    multipart: { ...fields, file: { name, mimeType: "application/pdf", buffer: Buffer.from(body) } },
  });

test("subida, duplicado, cabecera falsa, origen ajeno y confirmación", async ({ page }) => {
  await signIn(page, await createAccount());
  const request = page.request;
  const pdf = `%PDF-1.4 ${randomUUID()}`;

  const first = await upload(request, pdf, "Krankmeldung Hans Muster.pdf");
  expect(first.status()).toBe(201);
  const { id, sha256 } = (await first.json()) as { id: string; sha256: string };
  expect(sha256).toMatch(/^[0-9a-f]{64}$/);

  expect((await upload(request, pdf, "otro-nombre.pdf")).status()).toBe(409);
  expect((await upload(request, "<html>no es pdf</html>")).status()).toBe(415);
  expect((await upload(request, `${pdf}2`, "x.pdf", { origin: "https://evil.test" })).status()).toBe(403);
  expect((await upload(request, `${pdf}3`, "x.pdf", {})).status()).toBe(403);

  const file = await request.get(`/api/documents/${id}/file`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect(file.headers()["x-content-type-options"]).toBe("nosniff");
  expect(file.headers()["cache-control"]).toContain("no-store");
  expect(await file.text()).toBe(pdf);

  const confirmed = await request.post(`/api/documents/${id}/confirm`, { headers: { origin } });
  expect(await confirmed.json()).toEqual({ status: "document_backed", sha256 });

  // el nombre original (dato personal) no se conserva
  await page.goto("/es/documents");
  await expect(page.getByTestId("document-row")).toHaveCount(1);
  await expect(page.locator("body")).not.toContainText("Hans Muster");
});

test("sin sesión: 401; documento ajeno: 404", async ({ page, request, browser }) => {
  expect((await upload(request, "%PDF-1.4 x")).status()).toBe(401);

  await signIn(page, await createAccount());
  const { id } = (await (await upload(page.request, `%PDF-1.4 ${randomUUID()}`)).json()) as { id: string };

  const other = await (await browser.newContext()).newPage();
  await signIn(other, await createAccount());
  expect((await other.request.get(`/api/documents/${id}/file`)).status()).toBe(404);
  expect((await other.request.post(`/api/documents/${id}/confirm`, { headers: { origin } })).status()).toBe(404);
  expect((await other.request.get("/api/documents/no-uuid/file")).status()).toBe(404);
});
