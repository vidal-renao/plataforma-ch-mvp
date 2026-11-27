import { apiSession, fail, ownDocument, sameOrigin } from "@/lib/api";
import { getExtractor } from "@/services/extraction";
import { detectFileType } from "@/services/verification/file-signature";

/** EARS-DOC-002: devuelve una propuesta; no escribe nada. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  const document = await ownDocument(session, (await params).id);
  if (!document) return fail(404, "not_found");
  const { data, error } = await session.supabase.storage.from("documents").download(document.storage_path);
  if (error) return fail(404, "not_found");
  const bytes = new Uint8Array(await data.arrayBuffer());
  const type = detectFileType(bytes);
  if (!type || type.source_type === "email") return fail(415, "unsupported");
  try {
    const extractor = getExtractor(process.env as Parameters<typeof getExtractor>[0]);
    const result = await extractor.extract({
      bytes,
      mime: type.mime,
      docType: document.doc_type as Parameters<typeof extractor.extract>[0]["docType"],
    });
    return Response.json({ provider: extractor.provider, ...result });
  } catch {
    return fail(502, "extraction_failed");
  }
}
