import { fail } from "@/lib/api";
import { adminClient } from "@/lib/supabase/admin";
import { loadDataset } from "@/lib/data";
import { gateParser } from "@/lib/parser-budget";
import { BusyError, UPLOAD_WAIT_MS, withParserSlot } from "@/lib/rate-limit";
import { jsonRequest, localParsing } from "@/lib/upload-request";
import { parseFailure } from "@/services/extraction/failure";
import { localExtractor } from "@/services/extraction/local-parser";
import { insertProposals, proposalsFrom } from "@/services/ingestion/auto-propose";
import { inheritFromContracts } from "@/services/ingestion/inherit";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import { finalizeUpload, HashMismatchError, NotUploadedError, UploadRefSchema } from "@/services/ingestion/upload";
import { DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";

/**
 * Registro de un original que el navegador ya subió a Storage con la URL firmada de `/api/documents/sign` (Gate 1:
 * el archivo no pasa por el cuerpo de la función). Se descarga y se verifica antes de registrarlo.
 */
export async function POST(request: Request) {
  const checked = await jsonRequest(request, "upload");
  if (checked instanceof Response) return checked;
  const { session, body } = checked;
  const ref = UploadRefSchema.safeParse({ sha256: body.sha256, ext: body.ext });
  const { sha256: _sha, ext: _ext, ...fields } = body;
  void _sha;
  void _ext;
  const metadata = DocumentMetadataSchema.safeParse(fields);
  if (!ref.success || !metadata.success) return fail(400, "invalid");

  // T3.8: huecos de empresa de destino y referencia, desde el contrato confirmado del mismo empleador
  const known = await loadDataset(session.supabase, session.user.id).catch(() => null);
  const inherited = known ? inheritFromContracts(metadata.data, known.documents, known.links) : {};

  let result: { id: string; sha256: string; bytes: Uint8Array };
  try {
    result = await finalizeUpload({
      supabase: session.supabase,
      admin: adminClient(),
      userId: session.user.id,
      ref: ref.data,
      metadata: { ...metadata.data, ...inherited },
      removeObject: async (path) => void (await adminClient().storage.from("documents").remove([path])),
    });
  } catch (error) {
    if (error instanceof DuplicateDocumentError) return fail(409, "duplicate");
    if (error instanceof UnsupportedFileError) return fail(415, "unsupported");
    if (error instanceof HashMismatchError) return fail(400, "mismatch");
    if (error instanceof NotUploadedError) return fail(400, "not_uploaded");
    return fail(500, "upload_failed");
  }
  const { bytes } = result;

  // T3.2: propuestas automáticas de las nóminas. Un fallo aquí no invalida la subida.
  let proposed = 0;
  let parseError: string | undefined;
  // sin presupuesto de lector el documento se guarda igual (201), solo sin análisis automático
  const gate = localParsing() && metadata.data.doc_type === "lohnabrechnung" ? await gateParser(request.headers, session.user.id) : null;
  if (gate && "blocked" in gate) {
    parseError = ((await gate.blocked.json()) as { error: string }).error;
  } else if (gate) {
    try {
      const mime = ref.data.ext === "pdf" ? "application/pdf" : "other";
      const extraction = await withParserSlot(
        session.user.id,
        () => localExtractor.extract({ bytes, mime, docType: "lohnabrechnung" }),
        { waitMs: UPLOAD_WAIT_MS, charge: gate.charge },
      );
      proposed = await insertProposals(session.supabase, session.user.id, result.id, proposalsFrom(extraction));
    } catch (error) {
      // el documento ya está guardado: nunca se devuelve error, solo el motivo de que no haya propuestas
      proposed = 0;
      parseError = error instanceof BusyError ? "busy" : parseFailure(error).code;
    } finally {
      // si no llegó a leer, la reserva se devuelve; tras la lectura ya está ajustada (no-op)
      await gate.charge.settle(0);
    }
  }
  return Response.json({ id: result.id, sha256: result.sha256, proposed, ...(parseError ? { parse_error: parseError } : {}) }, { status: 201 });
}
