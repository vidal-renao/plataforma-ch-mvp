import { fail } from "@/lib/api";
import { jsonRequest } from "@/lib/upload-request";
import { signUpload, UploadRefSchema } from "@/services/ingestion/upload";
import { DuplicateDocumentError } from "@/services/verification/confirm-document";

/**
 * Gate 1: URL firmada para que el navegador suba el original directamente a Supabase Storage (Vercel no admite
 * cuerpos de más de 4,5 MB). La ruta la construye el servidor; la firma usa la sesión del usuario (RLS del bucket).
 */
export async function POST(request: Request) {
  const checked = await jsonRequest(request, "sign");
  if (checked instanceof Response) return checked;
  const ref = UploadRefSchema.safeParse(checked.body);
  if (!ref.success) return fail(400, "invalid");
  try {
    return Response.json(await signUpload({ supabase: checked.session.supabase, userId: checked.session.user.id, ref: ref.data }));
  } catch (error) {
    if (error instanceof DuplicateDocumentError) return fail(409, "duplicate");
    return fail(500, "upload_failed");
  }
}
