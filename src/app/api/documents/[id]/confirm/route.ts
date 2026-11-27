import { apiSession, fail, ownDocument, sameOrigin } from "@/lib/api";
import { confirmOwnDocument } from "@/lib/confirm";
import { DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  const document = await ownDocument(session, (await params).id);
  if (!document) return fail(404, "not_found");
  try {
    return Response.json(await confirmOwnDocument(session.token, document.id));
  } catch (error) {
    if (error instanceof DuplicateDocumentError) return fail(409, "duplicate");
    if (error instanceof UnsupportedFileError) return fail(415, "unsupported");
    return fail(409, "cannot_confirm");
  }
}
