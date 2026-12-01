/** Gate 1 (EARS-SEC-002, DOC-002): cada PDF se lee en un subproceso efímero con permisos, memoria y tiempo limitados. */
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

describe("lectura a través del subproceso real", () => {
  it.each([
    ["tabla Basis | Ansatz", TABLE_PAYSLIP, 5],
    ["tabla semanal", WEEKLY_PAYSLIP, 8],
  ])("%s: mismas propuestas que antes", async (_, rows, count) => {
    const bytes = await swissPdf(rows, { size: 8, step: 20 });
    const result = await localExtractor.extract({ bytes, mime: "application/pdf", docType: "otro" });
    expect(proposalsFrom(result)).toHaveLength(count);
  });

  it("acepta un Buffer de Node (readFile) igual que un Uint8Array", async () => {
    const bytes = Buffer.from(await small());
    expect((await readPdfRows(bytes)).length).toBeGreaterThan(0);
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

/** Esperar a que un PID deje de existir (el padre lo mata en `finally`). */
const gone = async (pid: number) => {
  for (let i = 0; i < 40; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};
const spawned = () => {
  const pids: number[] = [];
  return { pids, onSpawn: (pid: number) => pids.push(pid) };
};

describe("límites duros del subproceso", () => {
  it("timeout: el padre lo mata y la llamada termina", async () => {
    const started = Date.now();
    const { pids, onSpawn } = spawned();
    expect(await kind(readPdfRows(await small(), { script: fixture("loop"), timeoutMs: 500, onSpawn }))).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(await gone(pids[0]!)).toBe(true);
  });

  it("plazo duro del vigilante: si el padre no actúa, el hijo se corta solo y es timeout", async () => {
    const started = Date.now();
    const options = { script: fixture("loop"), timeoutMs: 8_000, hardDeadlineMs: 600 };
    expect(await kind(readPdfRows(await small(), options))).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(4_000);
  });

  it("montón agotado: no tumba el proceso y es 'memory'", async () => {
    expect(await kind(readPdfRows(await small(), { script: fixture("heap"), maxHeapMb: 32 }))).toBe("memory");
  });

  it("memoria fuera del montón: la corta el vigilante del hijo y es 'memory' (413)", async () => {
    const { pids, onSpawn } = spawned();
    expect(await kind(readPdfRows(await small(), { script: fixture("buffers"), maxRssGrowthMb: 200, onSpawn }))).toBe("memory");
    expect(await gone(pids[0]!)).toBe(true);
  });

  it.each(["crash", "silent", "unhandled"])("hijo que falla (%s): 'failed', no se confunde con el corte del vigilante", async (name) => {
    expect(await kind(readPdfRows(await small(), { script: fixture(name) }))).toBe("failed");
  });

  it("el hijo no recibe variables de entorno (ni claves)", async () => {
    process.env.GATE1_TEST_SECRET = "no-debe-llegar";
    const [row] = (await readPdfRows(await small(), { script: fixture("env") })) as unknown as [{ env: string[]; bytes: number }];
    delete process.env.GATE1_TEST_SECRET;
    // Windows añade por su cuenta variables del sistema (rutas y usuario), nunca las del padre
    const system = /^(HOMEDRIVE|HOMEPATH|LOGONSERVER|PATH|SYSTEMDRIVE|SYSTEMROOT|TEMP|TMP|USERDOMAIN|USERNAME|USERPROFILE|WINDIR|COMSPEC|PATHEXT|NODE_.*)$/i;
    expect(row.env.filter((name) => !system.test(name))).toEqual([]);
    expect(row.env).not.toContain("GATE1_TEST_SECRET");
    expect(row.bytes).toBeGreaterThan(0);
  });

  it("el hijo no puede leer archivos del proyecto (modelo de permisos de Node 24)", async () => {
    const [row] = (await readPdfRows(await small(), { script: fixture("reads-env-file") })) as unknown as [{ results: Record<string, string> }];
    expect(row.results).toEqual({ pkg: "ERR_ACCESS_DENIED", env: "ERR_ACCESS_DENIED", memory: "ERR_ACCESS_DENIED" });
  });

  it("una bomba de memoria de un usuario no bloquea ni afecta a la lectura simultánea de otro", async () => {
    const bytes = await swissPdf(TABLE_PAYSLIP, { size: 8, step: 20 });
    const bomb = kind(readPdfRows(await small(), { script: fixture("buffers"), maxRssGrowthMb: 200 }));
    const loop = kind(readPdfRows(await small(), { script: fixture("loop"), timeoutMs: 1_500 }));
    const real = readPdfRows(bytes);
    const [bombKind, loopKind, rows] = await Promise.all([bomb, loop, real]);
    expect(bombKind).toBe("memory");
    expect(loopKind).toBe("timeout");
    expect(rows.length).toBeGreaterThan(3);
  });

  it("muchas lecturas seguidas no dejan ningún proceso vivo", async () => {
    const bytes = await small();
    const { pids, onSpawn } = spawned();
    for (let i = 0; i < 6; i++) await readPdfRows(bytes, { onSpawn });
    expect(pids).toHaveLength(6);
    expect(new Set(pids).size).toBe(6);
    for (const pid of pids) expect(await gone(pid)).toBe(true);
  });
});

describe("respuesta HTTP sin detalles internos", () => {
  it.each([
    ["timeout", 503, "parse_timeout"],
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
