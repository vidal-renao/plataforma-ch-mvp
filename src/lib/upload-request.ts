import { MAX_BYTES } from "@/services/ingestion/upload";
import { apiSession, fail, sameOrigin } from "./api";
import { rateLimit } from "./rate-limit";

/** Comprobaciones comunes de toda ruta que recibe un archivo: sesión, origen, frecuencia y tamaño. */
export async function fileRequest(request: Request, bucket: "upload" | "analyze") {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  // antes de leer el cuerpo y de guardar nada
  const limited = rateLimit(bucket, session.user.id);
  if (limited) return limited;
  // margen para los campos y separadores multipart; se exige la longitud declarada
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!(length <= MAX_BYTES + 64 * 1024)) return fail(413, "too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return fail(400, "invalid");
  if (file.size > MAX_BYTES) return fail(413, "too_large");
  return { session, form, file };
}

/** El análisis automático solo existe con el parser local: nunca se envía nada sin consentimiento. */
export const localParsing = () => (process.env.EXTRACTION_PROVIDER || "local-parser") === "local-parser";
