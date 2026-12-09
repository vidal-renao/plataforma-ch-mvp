/**
 * EARS-DOC-001 (T2.5): subida y confirmación. Gate 1 (Vercel, cuerpo máximo 4,5 MB): el original va directo del
 * navegador a Supabase Storage con una URL firmada; el servidor solo firma y luego verifica y registra.
 */
import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { bigPdf, createAccount, directUpload, signIn } from "./helpers";

const origin = "http://localhost:3217";
const headers = { origin };
const fields = { doc_type: "lohnabrechnung", employer_name: "Test AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31" };
const sha = (body: string | Buffer) => createHash("sha256").update(body).digest("hex");

test("subida directa, duplicado, contenido falso, origen ajeno y confirmación", async ({ page }) => {
  await signIn(page, await createAccount());
  const request = page.request;
  const pdf = `%PDF-1.4 ${randomUUID()}`;

  const first = await directUpload(request, pdf, fields, { headers });
  expect(first.status()).toBe(201);
  const { id, sha256 } = (await first.json()) as { id: string; sha256: string };
  expect(sha256).toBe(sha(pdf));

  // mismo contenido: se rechaza al firmar, sin mover un byte
  expect((await directUpload(request, pdf, fields, { headers })).status()).toBe(409);

  // HTML declarado como PDF: 415, y el objeto se borra (la misma firma vuelve a ser posible)
  const html = `<html>${randomUUID()}</html>`;
  expect((await directUpload(request, html, fields, { headers })).status()).toBe(415);
  expect((await request.post("/api/documents/sign", { headers, data: { sha256: sha(html), ext: "pdf" } })).status()).toBe(200);

  // contenido distinto del hash firmado: 400 mismatch, y se borra
  const claimed = `%PDF-1.4 ${randomUUID()}`;
  const mismatch = await directUpload(request, `%PDF-1.4 ${randomUUID()}`, fields, { headers, sha256: sha(claimed) });
  expect(mismatch.status()).toBe(400);
  expect(await mismatch.json()).toEqual({ error: "mismatch" });
  expect((await request.post("/api/documents/sign", { headers, data: { sha256: sha(claimed), ext: "pdf" } })).status()).toBe(200);

  // registrar sin haber subido nada
  const missing = await request.post("/api/documents", { headers, data: { sha256: sha(randomUUID()), ext: "pdf", ...fields } });
  expect(missing.status()).toBe(400);
  expect(await missing.json()).toEqual({ error: "not_uploaded" });

  // referencia mal formada: nunca se construye una ruta con ella
  expect((await request.post("/api/documents/sign", { headers, data: { sha256: "../../x", ext: "pdf" } })).status()).toBe(400);
  expect((await request.post("/api/documents/sign", { headers, data: { sha256: sha("x"), ext: "html" } })).status()).toBe(400);

  // CSRF: firma y registro exigen el origen propio
  for (const path of ["/api/documents/sign", "/api/documents"]) {
    expect((await request.post(path, { headers: { origin: "https://evil.test" }, data: { sha256: sha("y"), ext: "pdf", ...fields } })).status()).toBe(403);
    expect((await request.post(path, { data: { sha256: sha("y"), ext: "pdf", ...fields } })).status()).toBe(403);
  }

  // ninguna ruta de subida acepta ya un archivo en el cuerpo (límite de Vercel): solo JSON pequeño
  for (const path of ["/api/documents/sign", "/api/documents"]) {
    const res = await request.post(path, { headers, multipart: { ...fields, file: { name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${"x".repeat(70_000)}`) } } });
    expect(res.status()).toBe(413);
  }

  const file = await request.get(`/api/documents/${id}/file`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect(file.headers()["x-content-type-options"]).toBe("nosniff");
  expect(file.headers()["content-security-policy"]).toContain("sandbox");
  expect(file.headers()["cache-control"]).toContain("no-store");
  expect(await file.text()).toBe(pdf);

  const confirmed = await request.post(`/api/documents/${id}/confirm`, { headers });
  expect(await confirmed.json()).toEqual({ status: "document_backed", sha256 });
});

test("sin sesión: 401; documento ajeno: 404", async ({ page, request, browser }) => {
  expect((await request.post("/api/documents/sign", { headers, data: { sha256: sha("z"), ext: "pdf" } })).status()).toBe(401);
  expect((await request.post("/api/documents", { headers, data: { sha256: sha("z"), ext: "pdf", ...fields } })).status()).toBe(401);

  await signIn(page, await createAccount());
  const { id } = (await (await directUpload(page.request, `%PDF-1.4 ${randomUUID()}`, fields, { headers })).json()) as { id: string };

  const other = await (await browser.newContext()).newPage();
  await signIn(other, await createAccount());
  expect((await other.request.get(`/api/documents/${id}/file`)).status()).toBe(404);
  expect((await other.request.post(`/api/documents/${id}/confirm`, { headers })).status()).toBe(404);
  expect((await other.request.get("/api/documents/no-uuid/file")).status()).toBe(404);
});

test("un PDF de 6 MB se sube desde el formulario, sin análisis previo, y se ve entero", async ({ page }) => {
  await signIn(page, await createAccount());
  await page.goto("/es/documents");
  const pdf = await bigPdf(6);
  await page.locator('input[name="file"]').setInputFiles({ name: "escaneado.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByTestId("upload-notice")).toContainText("4 MB");
  await page.locator('input[name="employer_name"]').fill("Grande AG");
  await page.locator('input[name="period_start"]').fill("2026-03-01");
  await page.locator('input[name="period_end"]').fill("2026-03-31");
  await page.getByRole("button", { name: /subir/i }).click();
  await expect(page.getByTestId("document-row")).toHaveCount(1, { timeout: 20_000 });
  // el nombre original (dato personal) no se conserva
  await expect(page.locator("body")).not.toContainText("escaneado");

  const href = await page.getByTestId("document-row").first().locator("a").getAttribute("href");
  const id = /[0-9a-f-]{36}/.exec(href ?? "")?.[0];
  const file = await page.request.get(`/api/documents/${id}/file`);
  expect(file.status()).toBe(200);
  expect((await file.body()).equals(pdf)).toBe(true);
});

test("cron de limpieza de huérfanos: solo con el secreto", async ({ request }) => {
  expect((await request.get("/api/cron/storage-cleanup")).status()).toBe(401);
  expect((await request.get("/api/cron/storage-cleanup", { headers: { authorization: "Bearer otro-secreto-cualquiera" } })).status()).toBe(401);
  const ok = await request.get("/api/cron/storage-cleanup", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(ok.status()).toBe(200);
  expect(typeof ((await ok.json()) as { removed: number }).removed).toBe("number");
});

test("el análisis previo rechaza archivos de más de 4 MB con 413", async ({ page }) => {
  await signIn(page, await createAccount());
  const res = await page.request.post("/api/documents/analyze", {
    headers,
    multipart: { file: { name: "x.pdf", mimeType: "application/pdf", buffer: await bigPdf(5) } },
  });
  expect(res.status()).toBe(413);
});

test("EARS-DOC-001: el formulario muestra en qué fase está la lectura y la subida", async ({ page }) => {
  await signIn(page, await createAccount());
  await page.goto("/es/documents");
  // se retienen las respuestas para poder observar cada fase sin depender de la velocidad de la máquina
  const hold = async (url: RegExp) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(url, async (route) => {
      await gate;
      await route.continue();
    });
    return release;
  };
  const releaseAnalyze = await hold(/\/api\/documents\/analyze$/);
  const releaseRegister = await hold(/\/api\/documents$/);
  const status = page.getByTestId("upload-progress");

  await page.locator('input[name="file"]').setInputFiles({
    name: "a.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(`%PDF-1.4 ${randomUUID()}`),
  });
  await expect(status).toContainText(/leer/i);
  releaseAnalyze();
  await expect(status).toBeHidden();

  await page.locator('input[name="employer_name"]').fill("Fases AG");
  await page.locator('input[name="period_start"]').fill("2026-03-01");
  await page.locator('input[name="period_end"]').fill("2026-03-31");
  await page.getByRole("button", { name: /subir/i }).click();
  // el original ya está en Storage (100 %); falta que el servidor lo verifique y registre
  await expect(status).toContainText("Comprobando y registrando");
  releaseRegister();
  await expect(page.getByTestId("document-row")).toHaveCount(1, { timeout: 20_000 });
  await expect(status).toBeHidden();
});
