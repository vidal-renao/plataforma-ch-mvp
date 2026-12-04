import { MAX_BYTES } from "@/services/ingestion/upload";
import { apiSession, fail, sameOrigin } from "./api";
import { gateParser, type BudgetCharge } from "./parser-budget";
import { rateLimit } from "./rate-limit";

/** Comprobaciones comunes de toda ruta que recibe un archivo: sesión, origen, frecuencia y tamaño. */
export async function fileRequest(request: Request, bucket: "upload" | "analyze") {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  // antes de leer el cuerpo y de guardar nada
  const limited = rateLimit(bucket, session.user.id);
  if (limited) return limited;
  // el análisis manual siempre lee: sin presupuesto, ni se lee el cuerpo (la subida guarda igualmente)
  let charge: BudgetCharge | undefined;
  if (bucket === "analyze" && localParsing()) {
    const gate = await gateParser(request.headers, session.user.id);
    if ("blocked" in gate) return gate.blocked;
    charge = gate.charge;
  }
  // sin lectura, la reserva se devuelve entera
  const refuse = async (status: number, code: string) => {
    await charge?.settle(0);
    return fail(status, code);
  };
  // margen para los campos y separadores multipart; se exige la longitud declarada
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!(length <= MAX_BYTES + 64 * 1024)) return refuse(413, "too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return refuse(400, "invalid");
  if (file.size > MAX_BYTES) return refuse(413, "too_large");
  return { session, form, file, charge };
}

/** El análisis automático solo existe con el parser local: nunca se envía nada sin consentimiento. */
export const localParsing = () => (process.env.EXTRACTION_PROVIDER || "local-parser") === "local-parser";
