/**
 * EARS-DOC-001: alta de un documento. El nombre del archivo del cliente se descarta; la ruta se deriva del
 * SHA-256, así que el mismo contenido no puede registrarse dos veces.
 *
 * Gate 1 (Vercel admite cuerpos de 4,5 MB como máximo): el navegador sube el original DIRECTAMENTE a Supabase
 * Storage con una URL firmada. El servidor:
 *  1. firma (`signUpload`) la ruta `<usuario de la sesión>/<sha256>.<ext>`, con la sesión del usuario, así que
 *     las políticas RLS del bucket (solo su carpeta, usuario no suprimido) siguen decidiendo;
 *  2. al registrar (`finalizeUpload`) descarga lo subido y comprueba tamaño, tipo real, Content-Type guardado y
 *     hash. Si algo no cuadra, BORRA el objeto: lo que no se verifica no se queda.
 *  3. solo el backend (service_role) inserta la fila en `documents` (A1): el usuario no puede registrar por REST.
 * El documento queda `pending`: pasa a `document_backed` cuando el usuario lo confirma.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DuplicateDocumentError, UnsupportedFileError } from "../verification/confirm-document";
import { detectFileType } from "../verification/file-signature";
import { sha256Hex } from "../verification/sha256";
import type { DocumentMetadata } from "./metadata";

export { ANALYZE_MAX_BYTES, MAX_BYTES } from "./limits";
import { MAX_BYTES } from "./limits";

/** Lo que manda el navegador: nunca una ruta. */
export const UploadRefSchema = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  ext: z.enum(["pdf", "png", "jpg", "eml"]),
});
export type UploadRef = z.infer<typeof UploadRefSchema>;

export const storagePath = (userId: string, ref: UploadRef) => `${userId}/${ref.sha256}.${ref.ext}`;

/** Se pidió registrar algo que no está en Storage. */
export class NotUploadedError extends Error {
  constructor() {
    super("object not uploaded");
    this.name = "NotUploadedError";
  }
}

/** Lo subido no es lo que se firmó. */
export class HashMismatchError extends Error {
  constructor() {
    super("content does not match its hash");
    this.name = "HashMismatchError";
  }
}

const alreadyExists = (message: string) => /exist|duplicate/i.test(message);

async function assertNotRegistered(supabase: SupabaseClient, userId: string, ref: UploadRef) {
  const existing = await supabase
    .from("documents")
    .select("id")
    .eq("user_id", userId)
    .or(`content_sha256.eq.${ref.sha256},storage_path.eq.${storagePath(userId, ref)}`)
    .limit(1);
  if (existing.error) throw new Error("duplicate check failed");
  if (existing.data.length > 0) throw new DuplicateDocumentError();
}

export async function signUpload(input: {
  /** Cliente con la sesión del usuario: la firma pasa por RLS. */
  supabase: SupabaseClient;
  userId: string;
  ref: UploadRef;
}): Promise<{ signedUrl: string } | { exists: true }> {
  const { supabase, userId, ref } = input;
  // un duplicado se descubre antes de mover un byte
  await assertNotRegistered(supabase, userId, ref);
  const signed = await supabase.storage.from("documents").createSignedUploadUrl(storagePath(userId, ref));
  if (signed.error) {
    // huérfano de un intento anterior sin registrar: no se vuelve a subir; el registro lo verifica
    if (alreadyExists(signed.error.message)) return { exists: true };
    throw new Error("sign failed");
  }
  return { signedUrl: signed.data.signedUrl };
}

export async function finalizeUpload(input: {
  /** Cliente con la sesión del usuario: solo lee (duplicados, descarga del objeto). */
  supabase: SupabaseClient;
  /** Solo backend (service_role): el usuario no puede insertar en `documents` (Gate 1, revisión Opus A1). */
  admin: SupabaseClient;
  userId: string;
  ref: UploadRef;
  metadata: DocumentMetadata;
  /** Solo backend: el usuario no puede borrar originales. Retira lo subido que no supera la verificación. */
  removeObject: (path: string) => Promise<void>;
}): Promise<{ id: string; sha256: string; bytes: Uint8Array }> {
  const { supabase, admin, userId, ref, metadata, removeObject } = input;
  const path = storagePath(userId, ref);
  // revisión Opus M1: una ruta ya registrada (quizá confirmada) nunca se descarga ni se borra desde aquí
  await assertNotRegistered(supabase, userId, ref);
  const downloaded = await supabase.storage.from("documents").download(path);
  if (downloaded.error || !downloaded.data) throw new NotUploadedError();
  const blob = downloaded.data;

  const reject = async (error: Error): Promise<never> => {
    // otra petición pudo registrarlo mientras tanto: entonces no se toca
    await assertNotRegistered(supabase, userId, ref);
    await removeObject(path);
    throw error;
  };
  if (blob.size > MAX_BYTES) return reject(new UnsupportedFileError());
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = detectFileType(bytes);
  // el Content-Type guardado lo fijó el navegador al subir: debe ser el real (Storage lo devuelve al servirlo)
  if (!type || type.ext !== ref.ext || blob.type.split(";")[0] !== type.mime) return reject(new UnsupportedFileError());
  if ((await sha256Hex(bytes)) !== ref.sha256) return reject(new HashMismatchError());

  // el dueño es el de la sesión, nunca un valor del cliente; la ruta la derivó el servidor
  const inserted = await admin
    .from("documents")
    .insert({ ...metadata, user_id: userId, source_type: type.source_type, storage_path: path })
    .select("id")
    .single();
  if (inserted.error) {
    // el objeto está verificado: se conserva (otro registro concurrente lo usa, o un reintento no vuelve a subir)
    if (inserted.error.code === "23505") throw new DuplicateDocumentError();
    // M3: la limpieza de huérfanos reclamó el objeto justo antes: se va a borrar, hay que subirlo de nuevo
    if (/being removed/.test(inserted.error.message)) throw new NotUploadedError();
    throw new Error("document registration failed");
  }
  return { id: inserted.data.id as string, sha256: ref.sha256, bytes };
}
