import { apiSession, fail, ownDocument, sameOrigin } from "@/lib/api";
import { BusyError, rateLimit, tooManyRequests, withParserSlot } from "@/lib/rate-limit";
import { getExtractor } from "@/services/extraction";
import {
  CONSENT_TEXT_VERSION,
  ConsentRequiredError,
  EXTERNAL_PROVIDER,
  EXTERNAL_REGION,
  MedicalDocumentError,
  runExtraction,
} from "@/services/extraction/consent";
import { parseFailureResponse } from "@/services/extraction/failure";
import { PdfParseError } from "@/services/extraction/pdf-text";
import { detectFileType } from "@/services/verification/file-signature";

/** EARS-DOC-002: devuelve una propuesta; solo escribe el consentimiento si el proveedor es externo. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  const limited = rateLimit("extract", session.user.id);
  if (limited) return limited;
  const document = await ownDocument(session, (await params).id);
  if (!document) return fail(404, "not_found");
  const { data, error } = await session.supabase.storage.from("documents").download(document.storage_path);
  if (error) return fail(404, "not_found");
  const bytes = new Uint8Array(await data.arrayBuffer());
  const type = detectFileType(bytes);
  if (!type || type.source_type === "email") return fail(415, "unsupported");
  const body = (await request.json().catch(() => null)) as { consent?: unknown } | null;
  try {
    const extractor = getExtractor(process.env as Parameters<typeof getExtractor>[0]);
    const run = () => runExtraction({
      extractor,
      consentVersion: typeof body?.consent === "string" ? body.consent : undefined,
      recordConsent: async () => {
        const { error: failed } = await session.supabase.from("extraction_consents").insert({
          user_id: session.user.id,
          document_id: document.id,
          provider: EXTERNAL_PROVIDER,
          region: EXTERNAL_REGION,
          consent_text_version: CONSENT_TEXT_VERSION,
        });
        if (failed) throw new Error("consent not recorded");
      },
      input: { bytes, mime: type.mime, docType: document.doc_type as Parameters<typeof extractor.extract>[0]["docType"] },
    });
    // el turno acota la CPU y memoria locales; un proveedor externo no las consume
    const result = extractor.external ? await run() : await withParserSlot(session.user.id, run);
    return Response.json({ provider: extractor.provider, ...result });
  } catch (cause) {
    if (cause instanceof ConsentRequiredError) return fail(400, "consent_required");
    if (cause instanceof MedicalDocumentError) return fail(422, "medical_document");
    if (cause instanceof BusyError) return tooManyRequests(5);
    if (cause instanceof PdfParseError) return parseFailureResponse(cause);
    return fail(502, "extraction_failed");
  }
}
