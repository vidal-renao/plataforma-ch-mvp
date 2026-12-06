/** Siembra por la API local (mismas reglas que producción) los datos de demostración para un usuario nuevo. */
import { createHash, randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { demo } from "../../src/lib/demo-data";

const api = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;

async function send(path: string, token: string, method: string, body: unknown, type = "application/json") {
  const res = await fetch(`${api()}${path}`, {
    method,
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      Authorization: `Bearer ${token}`,
      "Content-Type": type,
    },
    body: type === "application/json" ? JSON.stringify(body) : (body as string),
  });
  if (!res.ok) throw new Error(`seed ${method} ${path}: ${res.status} ${await res.text()}`);
  return res;
}

/** Token de prueba de Turnstile para llamadas directas a Supabase Auth (clave secreta de prueba en local). */
export const CAPTCHA = { gotrue_meta_security: { captcha_token: "XXXX.DUMMY.TOKEN.XXXX" } };

/** Espera a que el widget de Turnstile (clave de prueba) deje su token en el formulario. */
export async function captchaReady(page: Page) {
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, { timeout: 15_000 });
}

export interface Account {
  email: string;
  password: string;
  id: string;
}

export async function createAccount(): Promise<Account & { token: string }> {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  // el alta pública está cerrada (Gate 1, M4): la cuenta la crea service_role, como en el servidor
  await send("/auth/v1/admin/users", process.env.SUPABASE_SERVICE_ROLE_KEY!, "POST", { email, password, email_confirm: true });
  const res = await send("/auth/v1/token?grant_type=password", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, "POST", { email, password, ...CAPTCHA });
  const body = (await res.json()) as { access_token: string; user: { id: string } };
  return { email, password, id: body.user.id, token: body.access_token };
}

export async function seedDemoAccount(): Promise<Account> {
  const account = await createAccount();
  const { token, id: user_id } = account;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const ids = new Map<string, string>([...demo.documents, ...demo.entries].map((x) => [x.id, randomUUID()]));
  const id = (old: string | null | undefined) => (old ? ids.get(old)! : null);

  for (const d of demo.documents) {
    const { verification_status, created_at, content_sha256, ...rest } = d;
    void created_at;
    void content_sha256;
    // nombre como los del servidor (Gate 1, revisión Opus B2): `<usuario>/<sha256>.pdf`
    const storage_path = `${user_id}/${createHash("sha256").update(randomUUID()).digest("hex")}.pdf`;
    // A1: solo el backend registra documentos
    await send("/rest/v1/documents", service, "POST", {
      ...rest, id: id(d.id), user_id, storage_path, contract_document_id: id(d.contract_document_id),
    });
    const row = `/rest/v1/documents?id=eq.${id(d.id)}`;
    if (verification_status === "officially_verified") {
      await send(`/storage/v1/object/documents/${storage_path}`, token, "POST", `%PDF-1.4 ${randomUUID()}`, "application/pdf");
      const content_hash = randomUUID().replaceAll("-", "").repeat(2);
      await send(row, service, "PATCH", { verification_status: "document_backed", content_sha256: content_hash });
      await send(row, service, "PATCH", { verification_status: "officially_verified" });
    } else {
      // la base de datos no permite apuntes confirmados sobre un documento pendiente
      await send(row, token, "PATCH", { verification_status: "self_declared" });
    }
  }
  for (const e of demo.entries) {
    const { status, created_at, ...rest } = e;
    void created_at;
    await send("/rest/v1/ledger_entries", token, "POST", {
      ...rest, id: id(e.id), user_id, document_id: id(e.document_id), parent_entry_id: id(e.parent_entry_id),
    });
    if (status === "confirmed") await send(`/rest/v1/ledger_entries?id=eq.${id(e.id)}`, token, "PATCH", { status });
  }
  const { work_authorized, back_side_verified, ...permit } = demo.permit;
  const permitId = randomUUID();
  await send("/rest/v1/permit_profiles", token, "POST", { ...permit, id: permitId, user_id });
  await send(`/rest/v1/permit_profiles?id=eq.${permitId}`, service, "PATCH", { work_authorized, back_side_verified });
  return account;
}

export async function signIn(page: Page, account: Account, locale = "es") {
  await page.goto(`/${locale}/login`);
  await page.locator('input[name="email"]').fill(account.email);
  await page.locator('input[name="password"]').fill(account.password);
  await captchaReady(page);
  await page.locator('button[value="signin"]').click();
  // el acceso reserva y devuelve un intento en Postgres (límite de fuerza bruta); en frío y con la máquina
  // cargada puede pasar de 5 s
  await expect(page.getByTestId("sign-out")).toBeVisible({ timeout: 15_000 });
}

/** PDF anónimo real, distinto en cada llamada. */
export async function makePdf(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([595, 842]).drawText(`Lohnabrechnung (test) ${randomUUID()}`, { x: 50, y: 780, size: 12, font });
  return Buffer.from(await pdf.save());
}

/**
 * Subida como la hace el navegador (Gate 1, Vercel): firma en el servidor, PUT directo a Supabase Storage y registro.
 * Devuelve la respuesta de la firma si no es 200, o la del registro.
 */
export async function directUpload(
  request: APIRequestContext,
  body: Buffer | string,
  fields: Record<string, string>,
  options: { headers?: Record<string, string>; ext?: string; type?: string; sha256?: string } = {},
): Promise<APIResponse> {
  const bytes = Buffer.from(body);
  const sha256 = options.sha256 ?? createHash("sha256").update(bytes).digest("hex");
  const ext = options.ext ?? "pdf";
  const signed = await request.post("/api/documents/sign", { headers: options.headers, data: { sha256, ext } });
  if (signed.status() !== 200) return signed;
  const { signedUrl } = (await signed.json()) as { signedUrl?: string };
  if (signedUrl) {
    const put = await fetch(signedUrl, { method: "PUT", headers: { "content-type": options.type ?? "application/pdf" }, body: bytes });
    if (!put.ok) throw new Error(`PUT a Storage: ${put.status} ${await put.text()}`);
  }
  return request.post("/api/documents", { headers: options.headers, data: { sha256, ext, ...fields } });
}

/** PDF válido de más de `mb` MB (relleno tras el contenido): como un escaneado grande. */
export async function bigPdf(mb: number): Promise<Buffer> {
  const base = await makePdf();
  return Buffer.concat([base, Buffer.from(`\n%${"x".repeat(mb * 1024 * 1024)}\n`)]);
}
