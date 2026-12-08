/**
 * Gate 1 (Vercel, cuerpo máximo 4,5 MB): el navegador sube el original directamente a Supabase Storage con una URL
 * firmada; el servidor solo firma y después verifica lo subido (hash, tipo y tamaño) antes de registrarlo.
 */
import { describe, expect, it, vi } from "vitest";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import {
  finalizeUpload,
  HashMismatchError,
  MAX_BYTES,
  NotUploadedError,
  signUpload,
  storagePath,
  UploadRefSchema,
} from "@/services/ingestion/upload";
import { sha256Hex } from "@/services/verification/sha256";
import { DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";

const USER = "0618d08b-8cd1-4f5e-883c-8e6d676f8460";
const metadata = DocumentMetadataSchema.parse({
  doc_type: "otro", employer_name: "AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31",
});
const pdf = new TextEncoder().encode("%PDF-1.4 contenido");

interface Fake {
  existing?: unknown[];
  sign?: { data: { signedUrl: string } | null; error: { message: string } | null };
  blob?: Blob | null;
  insertError?: { code: string; message?: string } | null;
}
function fakeClient(fake: Fake) {
  const calls = { signed: [] as string[], downloaded: [] as string[], inserted: [] as Record<string, unknown>[] };
  const client = {
    storage: {
      from: () => ({
        createSignedUploadUrl: async (path: string) => {
          calls.signed.push(path);
          return fake.sign ?? { data: { signedUrl: `http://storage/${path}?token=t` }, error: null };
        },
        download: async (path: string) => {
          calls.downloaded.push(path);
          return fake.blob ? { data: fake.blob, error: null } : { data: null, error: { message: "Object not found" } };
        },
      }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ or: () => ({ limit: async () => ({ data: fake.existing ?? [], error: null }) }) }) }),
      // A1: el usuario ya no puede registrar documentos; si el código lo intenta, el test falla
      insert: () => {
        throw new Error("el cliente del usuario no debe insertar en documents");
      },
    }),
  };
  const admin = {
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        calls.inserted.push(row);
        return {
          select: () => ({
            single: async () => (fake.insertError ? { data: null, error: fake.insertError } : { data: { id: "doc-1" }, error: null }),
          }),
        };
      },
    }),
  };
  return { client: client as never, admin: admin as never, calls };
}

describe("referencia de subida (la manda el navegador)", () => {
  it("solo SHA-256 en hexadecimal y extensiones admitidas", () => {
    expect(UploadRefSchema.safeParse({ sha256: "a".repeat(64), ext: "pdf" }).success).toBe(true);
    expect(UploadRefSchema.safeParse({ sha256: "A".repeat(64), ext: "pdf" }).success).toBe(false);
    expect(UploadRefSchema.safeParse({ sha256: "a".repeat(63), ext: "pdf" }).success).toBe(false);
    expect(UploadRefSchema.safeParse({ sha256: "a".repeat(64), ext: "html" }).success).toBe(false);
    expect(UploadRefSchema.safeParse({ sha256: `../${"a".repeat(61)}`, ext: "pdf" }).success).toBe(false);
  });

  it("la ruta la construye el servidor con el usuario de la sesión", () => {
    expect(storagePath(USER, { sha256: "b".repeat(64), ext: "png" })).toBe(`${USER}/${"b".repeat(64)}.png`);
  });
});

describe("firma", () => {
  const ref = { sha256: "c".repeat(64), ext: "pdf" as const };

  it("firma solo la ruta del propio usuario", async () => {
    const { client, calls } = fakeClient({});
    expect(await signUpload({ supabase: client, userId: USER, ref })).toEqual({ signedUrl: `http://storage/${USER}/${"c".repeat(64)}.pdf?token=t` });
    expect(calls.signed).toEqual([`${USER}/${"c".repeat(64)}.pdf`]);
  });

  it("un documento ya registrado con ese contenido es un duplicado: no se firma nada", async () => {
    const { client, calls } = fakeClient({ existing: [{ id: "x" }] });
    await expect(signUpload({ supabase: client, userId: USER, ref })).rejects.toBeInstanceOf(DuplicateDocumentError);
    expect(calls.signed).toEqual([]);
  });

  it("un objeto huérfano de un intento anterior no se vuelve a subir: se registra lo que hay (tras verificarlo)", async () => {
    const { client } = fakeClient({ sign: { data: null, error: { message: "The resource already exists" } } });
    expect(await signUpload({ supabase: client, userId: USER, ref })).toEqual({ exists: true });
  });

  it("cualquier otro rechazo de Storage (RLS, usuario suprimido) es un error", async () => {
    const { client } = fakeClient({ sign: { data: null, error: { message: "new row violates row-level security policy" } } });
    await expect(signUpload({ supabase: client, userId: USER, ref })).rejects.toThrow(/sign/);
  });
});

describe("registro tras la subida directa", () => {
  const run = async (fake: Fake, ref: { sha256: string; ext: "pdf" | "png" | "jpg" | "eml" }) => {
    const { client, admin, calls } = fakeClient(fake);
    const removeObject = vi.fn(async () => {});
    const result = finalizeUpload({ supabase: client, admin, userId: USER, ref, metadata, removeObject });
    return { result, calls, removeObject };
  };

  it("A1: el registro lo hace el backend (service_role) con el usuario de la sesión, nunca el cliente del usuario", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, calls } = await run({ blob: new Blob([pdf], { type: "application/pdf" }) }, { sha256, ext: "pdf" });
    await result;
    expect(calls.inserted).toHaveLength(1);
  });

  it("contenido íntegro: se registra con la ruta derivada y devuelve los bytes para el análisis", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, calls, removeObject } = await run({ blob: new Blob([pdf], { type: "application/pdf" }) }, { sha256, ext: "pdf" });
    const done = await result;
    expect(done.id).toBe("doc-1");
    expect(done.sha256).toBe(sha256);
    expect(done.bytes).toEqual(pdf);
    expect(calls.inserted[0]).toMatchObject({ user_id: USER, source_type: "pdf", storage_path: `${USER}/${sha256}.pdf` });
    expect(removeObject).not.toHaveBeenCalled();
  });

  it("revisión Opus M1: una ruta ya registrada nunca se descarga ni se borra (aunque su contenido no cuadre)", async () => {
    const { result, calls, removeObject } = await run(
      { existing: [{ id: "confirmado" }], blob: new Blob([pdf], { type: "application/pdf" }) },
      { sha256: "f".repeat(64), ext: "pdf" },
    );
    await expect(result).rejects.toBeInstanceOf(DuplicateDocumentError);
    expect(calls.downloaded).toEqual([]);
    expect(removeObject).not.toHaveBeenCalled();
  });

  it("nada subido: error propio, sin registrar", async () => {
    const { result, calls } = await run({ blob: null }, { sha256: "d".repeat(64), ext: "pdf" });
    await expect(result).rejects.toBeInstanceOf(NotUploadedError);
    expect(calls.inserted).toEqual([]);
  });

  it("el hash no coincide con lo subido: se borra el objeto y no se registra", async () => {
    const { result, calls, removeObject } = await run({ blob: new Blob([pdf], { type: "application/pdf" }) }, { sha256: "e".repeat(64), ext: "pdf" });
    await expect(result).rejects.toBeInstanceOf(HashMismatchError);
    expect(removeObject).toHaveBeenCalledWith(`${USER}/${"e".repeat(64)}.pdf`);
    expect(calls.inserted).toEqual([]);
  });

  it("HTML declarado como PDF: se borra y se rechaza", async () => {
    const html = new TextEncoder().encode("<html><script>alert(1)</script>");
    const sha256 = await sha256Hex(html);
    const { result, removeObject, calls } = await run({ blob: new Blob([html], { type: "application/pdf" }) }, { sha256, ext: "pdf" });
    await expect(result).rejects.toBeInstanceOf(UnsupportedFileError);
    expect(removeObject).toHaveBeenCalledOnce();
    expect(calls.inserted).toEqual([]);
  });

  it("los bytes no son del tipo de la extensión: se borra y se rechaza", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, removeObject } = await run({ blob: new Blob([pdf], { type: "image/png" }) }, { sha256, ext: "png" });
    await expect(result).rejects.toBeInstanceOf(UnsupportedFileError);
    expect(removeObject).toHaveBeenCalledOnce();
  });

  it("Content-Type guardado distinto del real (lo fija el navegador al subir): se borra y se rechaza", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, removeObject } = await run({ blob: new Blob([pdf], { type: "image/png" }) }, { sha256, ext: "pdf" });
    await expect(result).rejects.toBeInstanceOf(UnsupportedFileError);
    expect(removeObject).toHaveBeenCalledOnce();
  });

  it("más grande que el máximo: se borra y se rechaza", async () => {
    const big = new Uint8Array(MAX_BYTES + 1);
    big.set(new TextEncoder().encode("%PDF-1.4"));
    const sha256 = await sha256Hex(big);
    const { result, removeObject } = await run({ blob: new Blob([big], { type: "application/pdf" }) }, { sha256, ext: "pdf" });
    await expect(result).rejects.toBeInstanceOf(UnsupportedFileError);
    expect(removeObject).toHaveBeenCalledOnce();
  });

  it("registro concurrente del mismo contenido: duplicado, y el objeto (válido) se conserva", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, removeObject } = await run(
      { blob: new Blob([pdf], { type: "application/pdf" }), insertError: { code: "23505" } },
      { sha256, ext: "pdf" },
    );
    await expect(result).rejects.toBeInstanceOf(DuplicateDocumentError);
    expect(removeObject).not.toHaveBeenCalled();
  });

  it("M3: el objeto está reclamado por la limpieza (se va a borrar): se pide subirlo de nuevo, sin borrar nada", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, removeObject } = await run(
      { blob: new Blob([pdf], { type: "application/pdf" }), insertError: { code: "P0001", message: "document object is being removed" } },
      { sha256, ext: "pdf" },
    );
    await expect(result).rejects.toBeInstanceOf(NotUploadedError);
    expect(removeObject).not.toHaveBeenCalled();
  });

  it("fallo al registrar: el objeto (válido) se conserva para reintentar sin volver a subir", async () => {
    const sha256 = await sha256Hex(pdf);
    const { result, removeObject } = await run(
      { blob: new Blob([pdf], { type: "application/pdf" }), insertError: { code: "23503" } },
      { sha256, ext: "pdf" },
    );
    await expect(result).rejects.toThrow(/registration/);
    expect(removeObject).not.toHaveBeenCalled();
  });
});
