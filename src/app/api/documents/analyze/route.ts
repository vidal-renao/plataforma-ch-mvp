import { fail } from "@/lib/api";
import { BusyError, parserBusy, withParserSlot } from "@/lib/rate-limit";
import { fileRequest, localParsing } from "@/lib/upload-request";
import { parseFailureResponse } from "@/services/extraction/failure";
import { localExtractor } from "@/services/extraction/local-parser";
import { detectFileType } from "@/services/verification/file-signature";

/** T3.2: lee el archivo en local para pre-rellenar el formulario. No guarda nada (ni Storage ni base de datos). */
export async function POST(request: Request) {
  const checked = await fileRequest(request, "analyze");
  if (checked instanceof Response) return checked;
  try {
    return await analyze(checked);
  } finally {
    // sin lectura (tipo no admitido...), la reserva se devuelve; tras la lectura ya está ajustada (no-op)
    await checked.charge?.settle(0);
  }
}

async function analyze(checked: Exclude<Awaited<ReturnType<typeof fileRequest>>, Response>) {
  if (!localParsing()) return Response.json({ fields: [], lines: [] });
  const bytes = new Uint8Array(await checked.file.arrayBuffer());
  const type = detectFileType(bytes);
  if (!type) return fail(415, "unsupported");
  try {
    return Response.json(await withParserSlot(checked.session.user.id, () => localExtractor.extract({ bytes, mime: type.mime, docType: "otro" }), { charge: checked.charge }));
  } catch (error) {
    if (error instanceof BusyError) return parserBusy();
    // solo la categoría: sin trazas ni texto del documento
    return parseFailureResponse(error);
  }
}
