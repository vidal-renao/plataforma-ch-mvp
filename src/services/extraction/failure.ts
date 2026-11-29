/** Traducción de un fallo de lectura a una respuesta HTTP sin detalles internos. */
import { PdfParseError, type PdfErrorKind } from "./pdf-text";

const RESPONSES: Record<PdfErrorKind, { status: number; code: string }> = {
  // límites de recursos: temporal, se puede reintentar
  timeout: { status: 503, code: "parse_timeout" },
  overloaded: { status: 503, code: "parser_unavailable" },
  // propios del documento
  memory: { status: 413, code: "parse_memory" },
  invalid: { status: 422, code: "invalid_pdf" },
  encrypted: { status: 422, code: "encrypted_pdf" },
  failed: { status: 422, code: "unreadable" },
};
const RETRY_AFTER_SECONDS = "10";

export const parseFailure = (error: unknown) => (error instanceof PdfParseError ? RESPONSES[error.kind] : RESPONSES.failed);

export function parseFailureResponse(error: unknown): Response {
  const { status, code } = parseFailure(error);
  return Response.json({ error: code }, { status, ...(status === 503 ? { headers: { "Retry-After": RETRY_AFTER_SECONDS } } : {}) });
}
