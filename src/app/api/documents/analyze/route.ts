import { fail } from "@/lib/api";
import { fileRequest, localParsing } from "@/lib/upload-request";
import { localExtractor } from "@/services/extraction/local-parser";
import { detectFileType } from "@/services/verification/file-signature";

/** T3.2: lee el archivo en local para pre-rellenar el formulario. No guarda nada (ni Storage ni base de datos). */
export async function POST(request: Request) {
  const checked = await fileRequest(request);
  if (checked instanceof Response) return checked;
  if (!localParsing()) return Response.json({ fields: [], lines: [] });
  const bytes = new Uint8Array(await checked.file.arrayBuffer());
  const type = detectFileType(bytes);
  if (!type) return fail(415, "unsupported");
  try {
    return Response.json(await localExtractor.extract({ bytes, mime: type.mime, docType: "otro" }));
  } catch {
    // sin detalles: podrían contener texto del documento
    return fail(422, "unreadable");
  }
}
