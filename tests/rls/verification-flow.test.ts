/** Flujo real contra Supabase local: subir, confirmar, hash en backend y bloqueo de duplicados. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { confirmDocument, UnsupportedFileError } from "@/services/verification/confirm-document";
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

  /** Ruta como la construye el servidor: `<usuario>/<sha256 del contenido>.<ext>`. */
  const pathOf = async (body: string, ext = "pdf") => `${user.id}/${await sha256Hex(new TextEncoder().encode(body))}.${ext}`;

  async function register(name: string, storagePath = name.includes("/") ? name : `${user.id}/${name}`) {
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
    const path = await pathOf(pdf);
    expect((await upload(path, pdf)).status).toBe(200);
    const id = await register(path);
    expect(await confirm(id)).toEqual({ status: "document_backed", sha256: await sha256Hex(new TextEncoder().encode(pdf)) });
  });

  it("el mismo PDF no se registra dos veces (la ruta es única) y otra fila no puede quedar respaldada por él", async () => {
    const res = await call("/rest/v1/documents", user.token, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        user_id: user.id, source_type: "pdf", storage_path: await pathOf(pdf), doc_type: "lohnabrechnung",
        employer_name: "Test AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31",
      }),
    });
    expect(res.status).toBe(409);
  });

  it("un archivo que no es PDF, imagen ni correo no respalda nada", async () => {
    const path = await pathOf("x");
    await upload(path, "x");
    const id = await register(path);
    await expect(confirm(id)).rejects.toThrow(UnsupportedFileError);
  });

  it("revisión Opus M2: subido y registrado por REST saltándose el servidor, con contenido que no es el de su hash: no respalda nada", async () => {
    const path = await pathOf(`%PDF-1.4 ${randomUUID()}`);
    await upload(path, `%PDF-1.4 ${randomUUID()}`);
    const id = await register(path);
    await expect(confirm(id)).rejects.toThrow(UnsupportedFileError);
  });

  it("revisión Opus M2: un nombre que no es el hash del contenido no respalda nada", async () => {
    // B2: Storage ya no admite el nombre libre; una fila antigua con ese nombre no tiene archivo y no respalda nada
    expect((await upload(`${user.id}/nombre-libre.pdf`, `%PDF-1.4 ${randomUUID()}`)).ok).toBe(false);
    const id = await register("nombre-libre.pdf");
    expect(await confirm(id)).toEqual({ status: "self_declared", sha256: null });
  });

  it("revisión Opus M2: la extensión del nombre debe ser la del tipo real", async () => {
    const body = `%PDF-1.4 ${randomUUID()}`;
    const path = await pathOf(body, "png");
    await call(`/storage/v1/object/documents/${path}`, user.token, { method: "POST", headers: { "Content-Type": "image/png" }, body });
    const id = await register(path);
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
