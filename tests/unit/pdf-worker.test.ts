/** Gate 1 (EARS-SEC-002, DOC-002): cada PDF se lee en un subproceso efímero con permisos, memoria y tiempo limitados. */
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { localExtractor } from "@/services/extraction/local-parser";
import { classifyExit, MAX_PDF_BYTES, PdfParseError, readPdfRows, type PdfErrorKind } from "@/services/extraction/pdf-text";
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

  /** Los fixtures de datos llevan su resultado serializado en `text` de la primera fila. */
  const data = async (name: string, options: Parameters<typeof readPdfRows>[1] = {}) =>
    JSON.parse((await readPdfRows(await small(), { script: fixture(name), ...options }))[0]!.text) as Record<string, unknown>;

  it("el hijo no recibe variables de entorno (ni claves)", async () => {
    process.env.GATE1_TEST_SECRET = "no-debe-llegar";
    const row = (await data("env")) as { env: string[]; bytes: number };
    delete process.env.GATE1_TEST_SECRET;
    // lo único que llega es lo que Windows añade por su cuenta (rutas y usuario): lista exacta (B2)
    const system = new Set(["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "PATH", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR"]);
    expect(row.env.filter((name) => !system.has(name.toUpperCase()))).toEqual([]);
    expect(row.bytes).toBeGreaterThan(0);
  });

  it("el hijo no puede leer archivos del proyecto (modelo de permisos de Node 24)", async () => {
    expect(await data("reads-env-file")).toEqual({ pkg: "ERR_ACCESS_DENIED", env: "ERR_ACCESS_DENIED", memory: "ERR_ACCESS_DENIED" });
  });

  it("C1: un worker creado por el hijo tampoco lee .env.local ni el proyecto (cwd vacío y dedicado)", async () => {
    const result = await data("worker-escape");
    expect(result).toEqual({ env: "ERR_ACCESS_DENIED", pkg: "ERR_ACCESS_DENIED", relative: expect.any(String), list: "ERR_ACCESS_DENIED", cwdList: expect.any(String) });
    // la ruta relativa y el listado del cwd no devuelven nunca contenido del proyecto
    expect(result.relative).not.toBe("READ");
  });

  it("C1: el hijo corre en un directorio temporal propio y vacío, que desaparece al terminar", async () => {
    const first = (await data("cwd")) as { cwd: string };
    const second = (await data("cwd")) as { cwd: string };
    expect(first.cwd.startsWith(os.tmpdir())).toBe(true);
    expect(first.cwd).not.toBe(process.cwd());
    expect(first.cwd).not.toBe(second.cwd);
    expect(existsSync(first.cwd)).toBe(false);
  });

  it("A1: node:sqlite no se puede cargar en el hijo", async () => {
    expect(await data("sqlite")).toEqual({ sqlite: "ERR_UNKNOWN_BUILTIN_MODULE" });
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
    for (let i = 0; i < 6; i++) {
      await readPdfRows(bytes, { onSpawn });
      // la lectura solo termina con su hijo ya muerto (Windows puede reutilizar PID, por eso no se compara unicidad)
      expect(() => process.kill(pids[i]!, 0)).toThrow();
    }
    expect(pids).toHaveLength(6);
  });
});

describe("M1: fallos de configuración son temporales (503), no del documento", () => {
  it("el hijo ni arranca (opción desconocida, como Node sin --permission)", async () => {
    expect(await kind(readPdfRows(await small(), { extraExecArgv: ["--opcion-que-no-existe"] }))).toBe("unavailable");
  });

  it("la tarea no se puede cargar (archivo ausente del paquete)", async () => {
    expect(await kind(readPdfRows(await small(), { script: fixture("no-existe") }))).toBe("unavailable");
  });
});

describe("M4: la respuesta del hijo se valida", () => {
  it.each(["bad-shape", "bad-kind", "huge-rows", "double-message"])("%s → failed controlado", async (name) => {
    expect(await kind(readPdfRows(await small(), { script: fixture(name) }))).toBe("failed");
  });
});

describe("M3: el turno se libera con el hijo ya muerto", () => {
  it("al rechazar por timeout o memoria, el PID ya no existe en ese mismo instante", async () => {
    for (const [name, options] of [["loop", { timeoutMs: 400 }], ["buffers", { maxRssGrowthMb: 200 }]] as const) {
      const { pids, onSpawn } = spawned();
      await kind(readPdfRows(await small(), { script: fixture(name), onSpawn, ...options }));
      expect(() => process.kill(pids[0]!, 0)).toThrow();
    }
  });
});

describe("clasificación de la salida (M1, M2)", () => {
  const base = { ready: true, timedOut: false, mark: "", code: 1 as number | null, signal: null as string | null, stderr: "" };
  it.each([
    ["marca de memoria", { mark: "M" }, "memory"],
    ["marca de plazo", { mark: "T" }, "timeout"],
    ["el padre venció el plazo", { timedOut: true }, "timeout"],
    ["aborto en Linux (SIGABRT)", { code: null, signal: "SIGABRT" }, "memory"],
    ["aborto en Windows (134)", { code: 134 }, "memory"],
    ["montón agotado en stderr", { stderr: "FATAL ERROR: Reached heap limit Allocation failed" }, "memory"],
    ["salió sin responder y sin marca", { code: 0 }, "failed"],
    ["murió por señal sin marca (OOM killer)", { code: null, signal: "SIGKILL" }, "unavailable"],
    ["murió antes de arrancar", { ready: false, code: 9 }, "unavailable"],
  ] as const)("%s → %s", (_, over, expected) => {
    expect(classifyExit({ ...base, ...over })).toBe(expected);
  });
});

describe("respuesta HTTP sin detalles internos", () => {
  it.each([
    ["timeout", 503, "parse_timeout"],
    ["unavailable", 503, "parser_unavailable"],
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
