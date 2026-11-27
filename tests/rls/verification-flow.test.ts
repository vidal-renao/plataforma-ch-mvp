/** Flujo real contra Supabase local: subir, confirmar, hash en backend y bloqueo de duplicados. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { confirmDocument, DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";
import { sha256Hex } from "@/services/verification/sha256";
import { anon, call, serviceKey, signUp, api, type Session } from "./local";

describe("verificación en 3 niveles (API real)", () => {
  let user: Session;
  let other: Session;
  const pdf = `%PDF-1.4 ${randomUUID()}`;

  const json = { "Content-Type": "application/json" };
  const upload = (path: string, body: string) =>
    call(`/storage/v1/object/documents/${path}`, user.token, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body,
    });

  async function register(name: string, storagePath = `${user.id}/${name}`) {
    const res = await call("/rest/v1/documents", user.token, {
      method: "POST",
      headers: { ...json, Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: user.id,
        source_type: "pdf",
        storage_path: storagePath,
        doc_type: "lohnabrechnung",
        employer_name: "Test AG",
        canton: "BS",
        period_start: "2026-03-01",
        period_end: "2026-03-31",
      }),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }[])[0]!.id;
  }

  const confirm = (documentId: string, token = user.token) =>
    confirmDocument({ apiUrl: api, anonKey: anon, serviceKey, userToken: token, documentId });

  beforeAll(async () => {
    user = await signUp();
    other = await signUp();
  });

  it("con archivo: document_backed y SHA-256 calculado en backend", async () => {
    expect((await upload(`${user.id}/a.pdf`, pdf)).status).toBe(200);
    const id = await register("a.pdf");
    expect(await confirm(id)).toEqual({ status: "document_backed", sha256: await sha256Hex(new TextEncoder().encode(pdf)) });
  });

  it("el mismo PDF con otro nombre se bloquea y queda pendiente", async () => {
    await upload(`${user.id}/copia.pdf`, pdf);
    const id = await register("copia.pdf");
    await expect(confirm(id)).rejects.toThrow(DuplicateDocumentError);
    const rows = await (await call(`/rest/v1/documents?id=eq.${id}&select=verification_status`, user.token)).json();
    expect(rows).toEqual([{ verification_status: "pending" }]);
    const selfDeclare = await call(`/rest/v1/documents?id=eq.${id}`, user.token, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ verification_status: "self_declared" }),
    });
    expect(selfDeclare.ok).toBe(false);
  });

  it("un archivo que no es PDF, imagen ni correo no respalda nada", async () => {
    await upload(`${user.id}/falso.pdf`, "x");
    const id = await register("falso.pdf");
    await expect(confirm(id)).rejects.toThrow(UnsupportedFileError);
  });

  it("sin archivo: self_declared", async () => {
    const id = await register("sin-archivo.pdf");
    expect(await confirm(id)).toEqual({ status: "self_declared", sha256: null });
  });

  it("otro usuario no puede confirmar el documento", async () => {
    const id = await register("ajeno.pdf");
    await expect(confirm(id, other.token)).rejects.toThrow(/not found/);
  });

  it("el dueño no puede marcarse officially_verified ni back_side_verified por REST", async () => {
    const id = await register("directo.pdf");
    const patch = await call(`/rest/v1/documents?id=eq.${id}`, user.token, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ verification_status: "officially_verified" }),
    });
    expect(patch.ok).toBe(false);
    const permit = await call("/rest/v1/permit_profiles", user.token, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ user_id: user.id, permit_type: "B", nationality_group: "EU_EFTA", canton: "BS", back_side_verified: true }),
    });
    expect(permit.ok).toBe(false);
  });
});
