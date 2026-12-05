import { ANALYZE_MAX_BYTES } from "@/services/ingestion/upload";
import { apiSession, fail, sameOrigin } from "./api";
import { gateParser, type BudgetCharge } from "./parser-budget";
import { rateLimit } from "./rate-limit";

/** Cuerpo máximo de la firma y del registro (JSON con metadatos): el archivo ya no pasa por el servidor. */
export const JSON_MAX_BYTES = 16 * 1024;

/** Comprobaciones comunes: sesión, origen (CSRF) y frecuencia, antes de leer el cuerpo. */
async function guarded(request: Request, bucket: "sign" | "upload" | "analyze") {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  const limited = rateLimit(bucket, session.user.id);
  if (limited) return limited;
  return session;
}

/** Firma y registro de la subida directa (Gate 1): solo JSON pequeño; se exige la longitud declarada. */
export async function jsonRequest(request: Request, bucket: "sign" | "upload") {
  const session = await guarded(request, bucket);
  if (session instanceof Response) return session;
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!(length <= JSON_MAX_BYTES)) return fail(413, "too_large");
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) return fail(400, "invalid");
  return { session, body: body as Record<string, unknown> };
}

/** Análisis previo: el archivo en el cuerpo, como máximo `ANALYZE_MAX_BYTES` (límite de Vercel). */
export async function fileRequest(request: Request) {
  const session = await guarded(request, "analyze");
  if (session instanceof Response) return session;
  // el análisis siempre lee: sin presupuesto, ni se lee el cuerpo
  let charge: BudgetCharge | undefined;
  if (localParsing()) {
    const gate = await gateParser(request.headers, session.user.id);
    if ("blocked" in gate) return gate.blocked;
    charge = gate.charge;
  }
  // sin lectura, la reserva se devuelve entera
  const refuse = async (status: number, code: string) => {
    await charge?.settle(0);
    return fail(status, code);
  };
  // margen para los separadores multipart; se exige la longitud declarada
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!(length <= ANALYZE_MAX_BYTES + 16 * 1024)) return refuse(413, "too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return refuse(400, "invalid");
  if (file.size > ANALYZE_MAX_BYTES) return refuse(413, "too_large");
  return { session, file, charge };
}

/** El análisis automático solo existe con el parser local: nunca se envía nada sin consentimiento. */
export const localParsing = () => (process.env.EXTRACTION_PROVIDER || "local-parser") === "local-parser";
