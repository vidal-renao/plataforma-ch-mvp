import { apiSession, fail, sameOrigin } from "@/lib/api";
import { adminClient } from "@/lib/supabase/admin";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import { MAX_BYTES, uploadDocument } from "@/services/ingestion/upload";
import { DuplicateDocumentError, UnsupportedFileError } from "@/services/verification/confirm-document";

export async function POST(request: Request) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  // margen para los campos y separadores multipart; se exige la longitud declarada
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!(length <= MAX_BYTES + 64 * 1024)) return fail(413, "too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return fail(400, "invalid");
  const fields = Object.fromEntries([...form.entries()].filter(([key]) => key !== "file"));
  const metadata = DocumentMetadataSchema.safeParse(fields);
  if (!metadata.success) return fail(400, "invalid");

  try {
    const result = await uploadDocument({
      supabase: session.supabase,
      userId: session.user.id,
      file: await file.arrayBuffer(),
      metadata: metadata.data,
      removeObject: async (path) => void (await adminClient().storage.from("documents").remove([path])),
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof DuplicateDocumentError) return fail(409, "duplicate");
    if (error instanceof UnsupportedFileError) return fail(415, "unsupported");
    return fail(500, "upload_failed");
  }
}
