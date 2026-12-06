/**
 * Gate 1, subida directa (revisión Opus B2): en el bucket `documents` solo caben nombres `<usuario>/<sha256>.<ext>`,
 * cada usuario tiene un tope de objetos sin registrar y el backend puede listar los huérfanos para borrarlos.
 * Contra Supabase LOCAL.
 */
import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { anon, api, call, serviceKey, signUp, type Session } from "./local";

const hex = () => createHash("sha256").update(randomUUID()).digest("hex");
const upload = (s: Session, name: string, body = `%PDF-1.4 ${randomUUID()}`) =>
  call(`/storage/v1/object/documents/${s.id}/${name}`, s.token, { method: "POST", headers: { "Content-Type": "application/pdf" }, body });
const sign = (s: Session, name: string) =>
  call(`/storage/v1/object/upload/sign/documents/${s.id}/${name}`, s.token, { method: "POST" });
const orphans = (token: string, olderThan = 0) =>
  call("/rest/v1/rpc/documents_orphans", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_older_than_s: olderThan, p_limit: 1000 }),
  });
async function register(s: Session, name: string) {
  const res = await call("/rest/v1/documents", serviceKey, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_id: s.id, source_type: "pdf", storage_path: `${s.id}/${name}`, doc_type: "lohnabrechnung",
      employer_name: "Test AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31",
    }),
  });
  expect(res.status).toBe(201);
}

describe("nombres de objeto", () => {
  it("solo `<sha256>.<ext>` en la carpeta propia: ni nombres libres, ni subcarpetas, ni otras extensiones", async () => {
    const s = await signUp();
    expect((await upload(s, `${hex()}.pdf`)).status).toBe(200);
    for (const name of ["a.pdf", `sub/${hex()}.pdf`, `${hex()}.html`, `${hex().toUpperCase()}.pdf`, `${hex()}.pdf.pdf`]) {
      expect((await upload(s, name)).ok, name).toBe(false);
    }
  });

  it("tampoco se firma una subida con nombre libre", async () => {
    const s = await signUp();
    expect((await sign(s, "libre.pdf")).ok).toBe(false);
    expect((await sign(s, `${hex()}.pdf`)).ok).toBe(true);
  });
});

describe("tope de objetos sin registrar", () => {
  it("20 por usuario; el 21.º se rechaza (también por URL firmada); registrar uno deja sitio", async () => {
    const s = await signUp();
    const names = Array.from({ length: 20 }, () => `${hex()}.pdf`);
    for (const name of names) expect((await upload(s, name)).status).toBe(200);
    expect((await upload(s, `${hex()}.pdf`)).ok).toBe(false);

    const signed = (await (await sign(s, `${hex()}.pdf`)).json()) as { url?: string };
    if (signed.url) {
      const put = await fetch(`${api}/storage/v1${signed.url}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: "%PDF-1.4 x" });
      expect(put.ok).toBe(false);
    }

    await register(s, names[0]!);
    expect((await upload(s, `${hex()}.pdf`)).status).toBe(200);
    // el tope es por usuario
    const other = await signUp();
    expect((await upload(other, `${hex()}.pdf`)).status).toBe(200);
  });
});

describe("tope con subidas concurrentes (revisión Opus M1)", () => {
  it("40 subidas a la vez: pasan 20 como máximo", async () => {
    const s = await signUp();
    const results = await Promise.all(Array.from({ length: 40 }, () => upload(s, `${hex()}.pdf`)));
    expect(results.filter((r) => r.ok).length).toBeLessThanOrEqual(20);
  });
});

describe("huérfanos", () => {
  it("el backend lista los objetos sin fila más antiguos que el plazo; no los registrados", async () => {
    const s = await signUp();
    const orphan = `${hex()}.pdf`;
    const kept = `${hex()}.pdf`;
    expect((await upload(s, orphan)).status).toBe(200);
    expect((await upload(s, kept)).status).toBe(200);
    await register(s, kept);

    const listed = (await (await orphans(serviceKey)).json()) as string[];
    expect(listed).toContain(`${s.id}/${orphan}`);
    expect(listed).not.toContain(`${s.id}/${kept}`);
    // recién subidos: con un plazo de 24 h no salen
    expect((await (await orphans(serviceKey, 86_400)).json()) as string[]).not.toContain(`${s.id}/${orphan}`);
  });

  it("solo service_role puede listarlos", async () => {
    const s = await signUp();
    expect((await orphans(s.token)).ok).toBe(false);
    expect((await orphans(anon)).ok).toBe(false);
  });
});
