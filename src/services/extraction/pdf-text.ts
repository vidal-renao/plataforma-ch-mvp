/**
 * Texto de un PDF con su posición. El análisis (CPU y memoria, sobre un archivo no fiable) corre en un
 * `worker_thread` nuevo por documento, con montón limitado, corte por tiempo y vigilancia de memoria.
 * Es protección de RECURSOS del proceso, NO un sandbox ni una barrera de seguridad: el worker comparte proceso
 * y puede leer archivos, abrir conexiones y lanzar procesos.
 * Un PDF escaneado (solo imagen) no produce filas.
 */
import path from "node:path";
import { Worker, type ResourceLimits } from "node:worker_threads";

export interface TextRow {
  page: number;
  /** Fila completa de izquierda a derecha. */
  text: string;
  /** Trozos separados por huecos de columna. */
  cells: string[];
  /** Normalizada 0..1, origen arriba a la izquierda. */
  box: { x: number; y: number; w: number; h: number };
}

/** `overloaded` y `timeout` son temporales (recursos); el resto describe el documento. */
export type PdfErrorKind = "timeout" | "overloaded" | "memory" | "invalid" | "encrypted" | "failed";

/** Solo la categoría: ni mensajes de la librería ni contenido del documento. */
export class PdfParseError extends Error {
  constructor(readonly kind: PdfErrorKind) {
    super(`pdf parse error: ${kind}`);
    this.name = "PdfParseError";
  }
}

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const PARSER_LIMITS = {
  timeoutMs: 10_000,
  /** Montón de V8 del worker. */
  resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 } as ResourceLimits,
  /**
   * `resourceLimits` no cuenta los ArrayBuffer (donde se descomprime un PDF): se vigila además el crecimiento
   * de la memoria residente del proceso mientras el worker trabaja.
   */
  maxRssGrowthMb: 384,
};
const WATCH_MS = 50;

export interface ParseOptions {
  /** Solo para tests. */
  script?: string;
  timeoutMs?: number;
  resourceLimits?: ResourceLimits;
  maxRssGrowthMb?: number;
}

// ruta desde la raíz del proyecto: el worker no se empaqueta (ver `outputFileTracingIncludes`)
const workerScript = () => path.join(process.cwd(), "src", "services", "extraction", "pdf-worker.mjs");

export function readPdfRows(bytes: Uint8Array, options: ParseOptions = {}): Promise<TextRow[]> {
  if (bytes.byteLength > MAX_PDF_BYTES) return Promise.reject(new PdfParseError("memory"));
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") return Promise.reject(new PdfParseError("invalid"));
  const limits = { ...PARSER_LIMITS, ...options };
  // copia que se transfiere al worker: el original del llamante queda intacto
  const copy = new Uint8Array(bytes);

  return new Promise<TextRow[]>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(options.script ?? workerScript(), {
        workerData: { bytes: copy },
        transferList: [copy.buffer],
        resourceLimits: limits.resourceLimits,
        // no hereda las variables de entorno (los archivos del disco siguen siendo legibles) ni escribe en el registro
        env: {},
        execArgv: [],
        stdout: true,
        stderr: true,
      });
    } catch {
      return reject(new PdfParseError("failed"));
    }
    worker.stdout.resume();
    worker.stderr.resume();

    let settled = false;
    const finish = (outcome: TextRow[] | PdfErrorKind) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      worker.removeAllListeners();
      // un error tardío durante el cierre no debe quedar sin manejar
      worker.on("error", () => {});
      void worker.terminate();
      if (typeof outcome === "string") reject(new PdfParseError(outcome));
      else resolve(outcome);
    };

    const baseline = process.memoryUsage.rss();
    const timer = setTimeout(() => finish("timeout"), limits.timeoutMs);
    const watch = setInterval(() => {
      // mide TODO el proceso: el crecimiento puede ser carga ajena, así que no se culpa al documento
      if (process.memoryUsage.rss() - baseline > limits.maxRssGrowthMb * 1024 * 1024) finish("overloaded");
    }, WATCH_MS);

    worker.on("message", (message: { ok: boolean; rows?: TextRow[]; kind?: PdfErrorKind }) =>
      finish(message.ok ? message.rows! : message.kind!),
    );
    worker.on("error", (error: NodeJS.ErrnoException) => finish(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "memory" : "failed"));
    // salir sin haber respondido es un fallo, sea cual sea el código
    worker.on("exit", () => finish("failed"));
  });
}
