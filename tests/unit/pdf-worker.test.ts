/** Sprint Pre-Gate 1 (EARS-SEC-002, DOC-002): el PDF se lee en un worker con límites duros. */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { localExtractor } from "@/services/extraction/local-parser";
import { MAX_PDF_BYTES, PdfParseError, readPdfRows, type PdfErrorKind } from "@/services/extraction/pdf-text";
import { proposalsFrom } from "@/services/ingestion/auto-propose";
import { parseFailure, parseFailureResponse } from "@/services/extraction/failure";
import { TABLE_PAYSLIP, WEEKLY_PAYSLIP } from "../fixtures/swiss-gav";
import { swissPdf } from "../fixtures/swiss-pdf";

const fixture = (name: string) => path.join(process.cwd(), "tests", "fixtures", "workers", `${name}.mjs`);
const small = () => swissPdf(["Lohnabrechnung März 2026"]);
const kind = async (promise: Promise<unknown>): Promise<PdfErrorKind | "ok"> =>
  promise.then(
    () => "ok" as const,
    (error: unknown) => {
      expect(error).toBeInstanceOf(PdfParseError);
      // nunca el texto del documento ni del worker
      expect((error as Error).message).not.toMatch(/sensible|\.mjs|at /);
      return (error as PdfParseError).kind;
    },
  );

/** PDF mínimo cifrado con el gestor estándar y una contraseña que no es la vacía. */
function encryptedPdf(): Uint8Array {
  const hex = "00".repeat(32);
  return new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n` +
      `3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\n` +
      `4 0 obj<</Filter/Standard/V 1/R 2/O<${hex}>/U<${hex}>/P -4>>endobj\n` +
      `trailer<</Size 5/Root 1 0 R/Encrypt 4 0 R/ID[<${"11".repeat(16)}><${"11".repeat(16)}>]>>\n%%EOF`,
  );
}

describe("lectura a través del worker real", () => {
  it.each([
    ["tabla Basis | Ansatz", TABLE_PAYSLIP, 5],
    ["tabla semanal", WEEKLY_PAYSLIP, 8],
  ])("%s: mismas propuestas que antes", async (_, rows, count) => {
    const bytes = await swissPdf(rows, { size: 8, step: 20 });
    const result = await localExtractor.extract({ bytes, mime: "application/pdf", docType: "otro" });
    expect(proposalsFrom(result)).toHaveLength(count);
  });

  it("no consume los bytes del llamante", async () => {
    const bytes = await small();
    const copy = bytes.slice();
    await readPdfRows(bytes);
    expect(bytes).toEqual(copy);
  });

  it("PDF corrupto, cifrado, sin cabecera o demasiado grande: errores tipados", async () => {
    expect(await kind(readPdfRows(new TextEncoder().encode("%PDF-1.4 basura")))).toBe("invalid");
    expect(await kind(readPdfRows(encryptedPdf()))).toBe("encrypted");
    expect(await kind(readPdfRows(new TextEncoder().encode("hola")))).toBe("invalid");
    const huge = new Uint8Array(MAX_PDF_BYTES + 1);
    huge.set(new TextEncoder().encode("%PDF-1.4"));
    expect(await kind(readPdfRows(huge))).toBe("memory");
  });
});

describe("límites duros", () => {
  it("timeout: el worker se corta y la llamada termina", async () => {
    const started = Date.now();
    expect(await kind(readPdfRows(await small(), { script: fixture("loop"), timeoutMs: 500 }))).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("montón agotado: no tumba el proceso", async () => {
    const options = { script: fixture("heap"), resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8 } };
    expect(await kind(readPdfRows(await small(), options))).toBe("memory");
  });

  it("memoria fuera del montón: la corta el vigilante, sin culpar al PDF (mide todo el proceso)", async () => {
    expect(await kind(readPdfRows(await small(), { script: fixture("buffers"), maxRssGrowthMb: 200 }))).toBe("overloaded");
  });

  it.each(["crash", "silent"])("worker que falla (%s)", async (name) => {
    expect(await kind(readPdfRows(await small(), { script: fixture(name) }))).toBe("failed");
  });

  it("el worker no recibe variables de entorno (ni claves)", async () => {
    const [row] = (await readPdfRows(await small(), { script: fixture("env") })) as unknown as [{ env: string[]; bytes: number }];
    expect(row.env).toEqual([]);
    expect(row.bytes).toBeGreaterThan(0);
  });

  it("muchas lecturas seguidas no dejan nada vivo", async () => {
    const bytes = await small();
    const before = process.getActiveResourcesInfo().filter((r) => /Timeout|Worker|MessagePort/i.test(r)).length;
    for (let i = 0; i < 6; i++) await readPdfRows(bytes);
    await new Promise((r) => setTimeout(r, 200));
    const after = process.getActiveResourcesInfo().filter((r) => /Timeout|Worker|MessagePort/i.test(r)).length;
    expect(after).toBeLessThanOrEqual(before + 1);
  });
});

describe("respuesta HTTP sin detalles internos", () => {
  it.each([
    ["timeout", 503, "parse_timeout"],
    ["overloaded", 503, "parser_unavailable"],
    ["memory", 413, "parse_memory"],
    ["invalid", 422, "invalid_pdf"],
    ["encrypted", 422, "encrypted_pdf"],
    ["failed", 422, "unreadable"],
  ] as const)("%s → %i", async (errorKind, status, code) => {
    expect(parseFailure(new PdfParseError(errorKind))).toEqual({ status, code });
    const response = parseFailureResponse(new PdfParseError(errorKind));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: code });
    // solo lo temporal invita a reintentar
    expect(response.headers.get("retry-after")).toBe(status === 503 ? "10" : null);
  });

  it("cualquier otro error es genérico", () => {
    expect(parseFailure(new Error("secreto"))).toEqual({ status: 422, code: "unreadable" });
  });
});
