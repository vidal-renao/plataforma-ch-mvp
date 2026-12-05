/**
 * Confirmación de un documento por su dueño. SOLO BACKEND: usa la clave service_role.
 * El hash se calcula aquí a partir del archivo almacenado; nunca lo aporta el cliente.
 */
import { detectFileType } from "./file-signature";
import { sha256Hex } from "./sha256";

export class DuplicateDocumentError extends Error {
  constructor() {
    super("duplicate document: same file content already registered");
    this.name = "DuplicateDocumentError";
  }
}

export class UnsupportedFileError extends Error {
  constructor() {
    super("unsupported file: not a PDF, PNG, JPEG or email message");
    this.name = "UnsupportedFileError";
  }
}

export interface ConfirmInput {
  apiUrl: string;
  anonKey: string;
  serviceKey: string;
  userToken: string;
  documentId: string;
}

export type ConfirmResult = { status: "document_backed"; sha256: string } | { status: "self_declared"; sha256: null };

interface DocumentRow {
  user_id: string;
  storage_path: string;
  verification_status: string;
}

export async function confirmDocument(input: ConfirmInput): Promise<ConfirmResult> {
  const { apiUrl, anonKey, serviceKey, userToken, documentId } = input;
  const asUser = { apikey: anonKey, Authorization: `Bearer ${userToken}` };
  const asService = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const byId = `${apiUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentId)}`;

  // Identidad y propiedad se comprueban con el token del usuario antes de usar service_role.
  const me = await fetch(`${apiUrl}/auth/v1/user`, { headers: asUser });
  if (!me.ok) throw new Error("invalid session");
  const userId = ((await me.json()) as { id: string }).id;
  const found = await fetch(`${byId}&select=user_id,storage_path,verification_status`, { headers: asUser });
  if (!found.ok) throw new Error(`document lookup failed: ${found.status}`);
  const doc = ((await found.json()) as DocumentRow[])[0];
  if (!doc || doc.user_id !== userId) throw new Error("document not found");
  if (doc.verification_status !== "pending" && doc.verification_status !== "self_declared") {
    throw new Error(`document cannot be confirmed from ${doc.verification_status}`);
  }

  const segments = doc.storage_path.split("/");
  if (segments[0] !== userId || segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new Error("invalid storage path");
  }
  const bytes = await download(`${apiUrl}/storage/v1/object/documents/${segments.map(encodeURIComponent).join("/")}`, asService);
  let sha256: string | null = null;
  if (bytes) {
    // revisión Opus M2: un archivo solo respalda si es el que el servidor habría registrado: nombre
    // `<usuario>/<sha256>.<ext>`, contenido con ese hash y tipo real igual a la extensión (aunque se haya subido y
    // registrado por REST saltándose `finalizeUpload`)
    const named = /^([0-9a-f-]{36})\/([0-9a-f]{64})\.(pdf|png|jpg|eml)$/.exec(doc.storage_path);
    const type = detectFileType(new Uint8Array(bytes));
    sha256 = await sha256Hex(bytes);
    if (!named || named[1] !== userId || !type || type.ext !== named[3] || sha256 !== named[2]) throw new UnsupportedFileError();
  }
  const result: ConfirmResult = sha256
    ? { status: "document_backed", sha256 }
    : { status: "self_declared", sha256: null };

  if (result.status === doc.verification_status) return result;

  const patch = await fetch(`${byId}&user_id=eq.${userId}&verification_status=eq.${doc.verification_status}`, {
    method: "PATCH",
    headers: { ...asService, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      verification_status: result.status,
      ...(result.sha256 ? { content_sha256: result.sha256 } : {}),
    }),
  });
  if (!patch.ok) {
    const error = (await patch.json().catch(() => ({}))) as { code?: string };
    if (error.code === "23505") throw new DuplicateDocumentError();
    throw new Error(`confirmation failed: ${patch.status}`);
  }
  if (((await patch.json()) as unknown[]).length !== 1) throw new Error("document changed during confirmation");
  return result;
}

/** Devuelve null si no hay archivo. Cualquier otro fallo se propaga: no degrada el nivel. */
async function download(url: string, headers: Record<string, string>): Promise<ArrayBuffer | null> {
  const res = await fetch(url, { headers });
  if (res.ok) {
    return res.arrayBuffer();
  }
  const body = (await res.json().catch(() => ({}))) as { statusCode?: string | number; error?: string };
  if (res.status === 404 || String(body.statusCode) === "404" || body.error === "not_found") return null;
  throw new Error(`storage download failed: ${res.status}`);
}
