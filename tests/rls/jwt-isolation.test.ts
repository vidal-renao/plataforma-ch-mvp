/**
 * EARS-SEC-002 (criterio QA): el Usuario B, con su JWT real, intenta leer filas y archivos del Usuario A.
 * Requiere `npx supabase start`. Se niega a ejecutarse contra cualquier host que no sea local.
 */
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

const env = Object.fromEntries(
  [...execSync("npx supabase status -o env", { stdio: ["ignore", "pipe", "ignore"] }).toString().matchAll(/^(\w+)="(.*)"/gm)].map(
    (m) => [m[1]!, m[2]!],
  ),
);
const api = env.API_URL!;
const anon = env.ANON_KEY!;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(api)) throw new Error("solo contra Supabase local");

const call = (path: string, token: string, init: RequestInit = {}) =>
  fetch(`${api}${path}`, {
    ...init,
    headers: { apikey: anon, Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });

async function signUp() {
  const res = await call("/auth/v1/signup", anon, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, password: randomUUID() }),
  });
  const body = (await res.json()) as { access_token: string; user: { id: string } };
  return { token: body.access_token, id: body.user.id };
}

describe("EARS-SEC-002 — aislamiento con JWT reales", () => {
  let a: { token: string; id: string };
  let b: { token: string; id: string };
  let path: string;
  const upload = (token: string, objectPath: string) =>
    call(`/storage/v1/object/documents/${objectPath}`, token, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: "%PDF-1.4 test",
    });

  beforeAll(async () => {
    a = await signUp();
    b = await signUp();
    path = `${a.id}/${randomUUID()}.pdf`;
    expect((await upload(a.token, path)).status).toBe(200);
    const res = await call("/rest/v1/documents", a.token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: a.id,
        source_type: "pdf",
        storage_path: path,
        doc_type: "lohnabrechnung",
        employer_name: "Test AG",
        canton: "BS",
        period_start: "2026-03-01",
        period_end: "2026-03-31",
      }),
    });
    expect(res.status).toBe(201);
  });

  it("A lee su fila y obtiene URL firmada temporal (EARS-DOC-001)", async () => {
    expect(await (await call("/rest/v1/documents?select=id", a.token)).json()).toHaveLength(1);
    const signed = await call(`/storage/v1/object/sign/documents/${path}`, a.token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 60 }),
    });
    expect(signed.status).toBe(200);
  });

  it("B obtiene 0 filas", async () => {
    expect(await (await call("/rest/v1/documents?select=id", b.token)).json()).toEqual([]);
  });

  it("B no descarga, firma, sobrescribe ni borra el archivo de A", async () => {
    expect((await call(`/storage/v1/object/authenticated/documents/${path}`, b.token)).ok).toBe(false);
    const signed = await call(`/storage/v1/object/sign/documents/${path}`, b.token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 60 }),
    });
    expect(signed.ok).toBe(false);
    expect((await upload(b.token, path)).ok).toBe(false);
    await call(`/storage/v1/object/documents/${path}`, b.token, { method: "DELETE" });
    expect((await call(`/storage/v1/object/authenticated/documents/${path}`, a.token)).status).toBe(200);
  });

  it("A no sobrescribe ni borra su propio original", async () => {
    const overwrite = await call(`/storage/v1/object/documents/${path}`, a.token, {
      method: "POST",
      headers: { "Content-Type": "application/pdf", "x-upsert": "true" },
      body: "%PDF-1.4 changed",
    });
    expect(overwrite.ok).toBe(false);
    await call(`/storage/v1/object/documents/${path}`, a.token, { method: "DELETE" });
    const original = await call(`/storage/v1/object/authenticated/documents/${path}`, a.token);
    expect(await original.text()).toBe("%PDF-1.4 test");
  });

  it("el bucket no es público", async () => {
    expect((await fetch(`${api}/storage/v1/object/public/documents/${path}`)).ok).toBe(false);
  });
});
