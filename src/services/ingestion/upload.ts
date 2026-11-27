/**
 * EARS-DOC-001: alta de un documento. El nombre del archivo del cliente se descarta; la ruta se deriva del
 * SHA-256 calculado aquí, así que el mismo contenido no puede registrarse dos veces.
 * El documento queda `pending`: pasa a `document_backed` cuando el usuario lo confirma, porque a partir
 * de ese momento sus metadatos quedan congelados.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DuplicateDocumentError, UnsupportedFileError } from "../verification/confirm-document";
import { detectFileType } from "../verification/file-signature";
import { sha256Hex } from "../verification/sha256";
import type { DocumentMetadata } from "./metadata";

export const MAX_BYTES = 20 * 1024 * 1024;

export async function uploadDocument(input: {
  /** Cliente con la sesión del usuario: todo pasa por RLS. */
  supabase: SupabaseClient;
  userId: string;
  file: ArrayBuffer;
  metadata: DocumentMetadata;
  /** Solo backend: el usuario no puede borrar originales; sirve para no dejar huérfanos. */
  removeObject: (path: string) => Promise<void>;
}): Promise<{ id: string; sha256: string }> {
  const { supabase, userId, file, metadata, removeObject } = input;
  const type = detectFileType(new Uint8Array(file));
  if (!type || file.byteLength > MAX_BYTES) throw new UnsupportedFileError();
  const sha256 = await sha256Hex(file);
  const path = `${userId}/${sha256}.${type.ext}`;

  const existing = await supabase
    .from("documents")
    .select("id")
    .eq("user_id", userId)
    .or(`content_sha256.eq.${sha256},storage_path.eq.${path}`)
    .limit(1);
  if (existing.error) throw new Error("duplicate check failed");
  if (existing.data.length > 0) throw new DuplicateDocumentError();

  const bucket = supabase.storage.from("documents");
  const stored = await bucket.upload(path, file, { contentType: type.mime, upsert: false });
  // "ya existe" = huérfano de un intento anterior con el mismo contenido
  if (stored.error && !/exist|duplicate/i.test(stored.error.message)) throw new Error("storage upload failed");

  const inserted = await supabase
    .from("documents")
    .insert({ ...metadata, user_id: userId, source_type: type.source_type, storage_path: path })
    .select("id")
    .single();
  if (inserted.error) {
    if (inserted.error.code === "23505") throw new DuplicateDocumentError();
    // solo se limpia lo que creó esta petición: otra concurrente puede haber registrado el mismo objeto
    if (!stored.error) await removeObject(path);
    throw new Error("document registration failed");
  }
  return { id: inserted.data.id as string, sha256 };
}
