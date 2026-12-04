import { fail } from "@/lib/api";
import { adminClient } from "@/lib/supabase/admin";
import { loadDataset } from "@/lib/data";
import { gateParser } from "@/lib/parser-budget";
import { BusyError, UPLOAD_WAIT_MS, withParserSlot } from "@/lib/rate-limit";
import { fileRequest, localParsing } from "@/lib/upload-request";
import { parseFailure } from "@/services/extraction/failure";
import { localExtractor } from "@/services/extraction/local-parser";
import { insertProposals, proposalsFrom } from "@/services/ingestion/auto-propose";
import { inheritFromContracts } from "@/services/ingestion/inherit";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import { uploadDocument } from "@/services/ingestion/upload";
import { DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";

export async function POST(request: Request) {
  const checked = await fileRequest(request, "upload");
  if (checked instanceof Response) return checked;
  const { session, form, file } = checked;
  const fields = Object.fromEntries([...form.entries()].filter(([key]) => key !== "file"));
  const metadata = DocumentMetadataSchema.safeParse(fields);
  if (!metadata.success) return fail(400, "invalid");

  // T3.8: huecos de empresa de destino y referencia, desde el contrato confirmado del mismo empleador
  const known = await loadDataset(session.supabase, session.user.id).catch(() => null);
  const inherited = known ? inheritFromContracts(metadata.data, known.documents, known.links) : {};

  const bytes = await file.arrayBuffer();
  let result: { id: string; sha256: string };
  try {
    result = await uploadDocument({
      supabase: session.supabase,
      userId: session.user.id,
      file: bytes,
      metadata: { ...metadata.data, ...inherited },
      removeObject: async (path) => void (await adminClient().storage.from("documents").remove([path])),
    });
  } catch (error) {
    if (error instanceof DuplicateDocumentError) return fail(409, "duplicate");
    if (error instanceof UnsupportedFileError) return fail(415, "unsupported");
    return fail(500, "upload_failed");
  }

  // T3.2: propuestas automáticas de las nóminas. Un fallo aquí no invalida la subida.
  let proposed = 0;
  let parseError: string | undefined;
  // sin presupuesto de lector el documento se guarda igual (201), solo sin análisis automático
  const gate = localParsing() && metadata.data.doc_type === "lohnabrechnung" ? await gateParser(request.headers, session.user.id) : null;
  if (gate && "blocked" in gate) {
    parseError = ((await gate.blocked.json()) as { error: string }).error;
  } else if (gate) {
    try {
      const head = new Uint8Array(bytes.slice(0, 5));
      const mime = new TextDecoder().decode(head) === "%PDF-" ? "application/pdf" : "other";
      const extraction = await withParserSlot(
        session.user.id,
        () => localExtractor.extract({ bytes: new Uint8Array(bytes), mime, docType: "lohnabrechnung" }),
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
  return Response.json({ ...result, proposed, ...(parseError ? { parse_error: parseError } : {}) }, { status: 201 });
}
