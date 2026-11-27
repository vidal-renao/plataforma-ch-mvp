/** Proveedor predeterminado: gratuito y local. El documento no sale del proceso del servidor. */
import { parseSwissDocument } from "./parse-swiss";
import { readPdfRows } from "./pdf-text";
import type { DocumentExtractor } from "./types";

export const localExtractor: DocumentExtractor = {
  provider: "local-parser",
  external: false,
  async extract({ bytes, mime, docType }) {
    // sin OCR: imágenes y correos se rellenan a mano
    if (mime !== "application/pdf") return { fields: [], lines: [] };
    const rows = await readPdfRows(bytes).catch(() => []);
    return rows.length ? parseSwissDocument(rows, docType) : { fields: [], lines: [] };
  },
};
