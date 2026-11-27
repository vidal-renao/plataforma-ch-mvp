import { MAX_BYTES } from "@/services/ingestion/upload";
import { apiSession, fail, sameOrigin } from "./api";

/** Comprobaciones comunes de toda ruta que recibe un archivo: sesión, origen y tamaño declarado. */
export async function fileRequest(request: Request) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  // margen para los campos y separadores multipart; se exige la longitud declarada
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!(length <= MAX_BYTES + 64 * 1024)) return fail(413, "too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return fail(400, "invalid");
  return { session, form, file };
}

/** El análisis automático solo existe con el parser local: nunca se envía nada sin consentimiento. */
export const localParsing = () => (process.env.EXTRACTION_PROVIDER || "local-parser") === "local-parser";
