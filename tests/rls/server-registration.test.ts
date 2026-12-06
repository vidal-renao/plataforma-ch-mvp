/**
 * Gate 1, subida directa (revisión Opus de B2, A1): solo el backend (service_role) registra documentos. Un usuario
 * no puede crear filas por REST con una `storage_path` arbitraria ni apuntar un documento pendiente a otro objeto.
 * Contra Supabase LOCAL.
 */
import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { call, serviceKey, signUp, type Session } from "./local";

const hex = () => createHash("sha256").update(randomUUID()).digest("hex");
const row = (s: Session, name = `${hex()}.pdf`) => ({
  user_id: s.id, source_type: "pdf", storage_path: `${s.id}/${name}`, doc_type: "lohnabrechnung",
  employer_name: "Test AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31",
});
const post = (token: string, body: unknown) =>
  call("/rest/v1/documents", token, { method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify(body) });

describe("registro de documentos solo desde el backend", () => {
  it("el usuario no puede insertar un documento por REST (ni con su propio user_id)", async () => {
    const s = await signUp();
    const res = await post(s.token, row(s));
    expect([401, 403]).toContain(res.status);
  });

  it("tampoco con las columnas nuevas (open_ended, employer_address): la fila es válida, solo falta el privilegio", async () => {
    const s = await signUp();
    const valid = { ...row(s), doc_type: "einsatzvertrag", open_ended: true, employer_address: "Calle 1", period_end: null };
    // la misma fila la acepta el backend: lo que rechaza al usuario es el privilegio, no una restricción de datos
    expect((await post(serviceKey, valid)).status).toBe(201);
    const res = await post(s.token, { ...valid, storage_path: `${s.id}/${hex()}.pdf` });
    expect([401, 403]).toContain(res.status);
  });

  it("service_role sí registra, y el dueño lo ve", async () => {
    const s = await signUp();
    const created = await post(serviceKey, row(s));
    expect(created.status).toBe(201);
    const { id } = ((await created.json()) as { id: string }[])[0]!;
    const own = await call(`/rest/v1/documents?id=eq.${id}&select=id`, s.token);
    expect(((await own.json()) as unknown[]).length).toBe(1);
  });

  it("el usuario no puede cambiar la ruta, el origen, el id ni la fecha de alta de un documento registrado", async () => {
    const s = await signUp();
    const created = await post(serviceKey, row(s));
    const { id } = ((await created.json()) as { id: string }[])[0]!;
    const patch = (body: unknown) =>
      call(`/rest/v1/documents?id=eq.${id}`, s.token, { method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify(body) });
    for (const body of [
      { storage_path: `${s.id}/${hex()}.pdf` },
      { source_type: "png" },
      { id: randomUUID() },
      { created_at: "2020-01-01T00:00:00Z" },
    ]) {
      const res = await patch(body);
      expect([401, 403], JSON.stringify(body)).toContain(res.status);
    }
    // lo que sí edita (metadatos de un documento pendiente) sigue funcionando
    expect((await patch({ employer_name: "Otra AG" })).ok).toBe(true);
  });
});
