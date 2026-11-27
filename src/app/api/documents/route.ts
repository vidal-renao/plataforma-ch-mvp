import { fail } from "@/lib/api";
import { adminClient } from "@/lib/supabase/admin";
import { fileRequest, localParsing } from "@/lib/upload-request";
import { localExtractor } from "@/services/extraction/local-parser";
import { insertProposals, proposalsFrom } from "@/services/ingestion/auto-propose";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import { uploadDocument } from "@/services/ingestion/upload";
import { DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";

export async function POST(request: Request) {
  const checked = await fileRequest(request);
  if (checked instanceof Response) return checked;
  const { session, form, file } = checked;
  const fields = Object.fromEntries([...form.entries()].filter(([key]) => key !== "file"));
  const metadata = DocumentMetadataSchema.safeParse(fields);
  if (!metadata.success) return fail(400, "invalid");

  const bytes = await file.arrayBuffer();
  let result: { id: string; sha256: string };
  try {
    result = await uploadDocument({
      supabase: session.supabase,
      userId: session.user.id,
      file: bytes,
      metadata: metadata.data,
      removeObject: async (path) => void (await adminClient().storage.from("documents").remove([path])),
    });
  } catch (error) {
    if (error instanceof DuplicateDocumentError) return fail(409, "duplicate");
    if (error instanceof UnsupportedFileError) return fail(415, "unsupported");
    return fail(500, "upload_failed");
  }

  // T3.2: propuestas automáticas de las nóminas. Un fallo aquí no invalida la subida.
  let proposed = 0;
  if (localParsing() && metadata.data.doc_type === "lohnabrechnung") {
    try {
      const head = new Uint8Array(bytes.slice(0, 5));
      const mime = new TextDecoder().decode(head) === "%PDF-" ? "application/pdf" : "other";
      const extraction = await localExtractor.extract({ bytes: new Uint8Array(bytes), mime, docType: "lohnabrechnung" });
      proposed = await insertProposals(session.supabase, session.user.id, result.id, proposalsFrom(extraction));
    } catch {
      proposed = 0;
    }
  }
  return Response.json({ ...result, proposed }, { status: 201 });
}
