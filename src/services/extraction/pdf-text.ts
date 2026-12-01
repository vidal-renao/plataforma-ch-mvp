/**
 * Texto de un PDF con su posición. El análisis (CPU y memoria, sobre un archivo no fiable) corre en un SUBPROCESO
 * efímero por documento (`child_process.fork` de `pdf-child.mjs`), con:
 *  - modelo de permisos de Node (`--permission`): solo lee el arranque, el vigilante, la tarea y pdf.js; sin
 *    escritura, sin procesos hijos, sin addons. `--allow-worker` solo existe para el vigilante: el código que
 *    procesa el PDF también podría crear workers (siguen sin tener permisos de disco). La red NO se bloquea.
 *  - entorno vacío (ninguna clave heredada),
 *  - montón de V8 limitado (`--max-old-space-size`) y un vigilante DENTRO del hijo que mide su RSS cada 50 ms:
 *    no existe una API barata para medir el RSS de otro PID en Windows (`tasklist` tarda 170-460 ms),
 *  - plazo: 10 s en el padre (SIGKILL en `finally`) y plazo duro del vigilante como red si el padre desaparece.
 * Requiere Node >= 24 (modelo de permisos estable). Un PDF escaneado (solo imagen) no produce filas.
 * Es aislamiento de recursos y de disco, no un sandbox completo: el hijo conserva acceso a la red.
 */
import { fork } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface TextRow {
  page: number;
  /** Fila completa de izquierda a derecha. */
  text: string;
  /** Trozos separados por huecos de columna. */
  cells: string[];
  /** Normalizada 0..1, origen arriba a la izquierda. */
  box: { x: number; y: number; w: number; h: number };
}

/** Solo `timeout` es temporal (reintentable); el resto describe el documento. */
export type PdfErrorKind = "timeout" | "memory" | "invalid" | "encrypted" | "failed";

/** Solo la categoría: ni mensajes de la librería ni contenido del documento. */
export class PdfParseError extends Error {
  constructor(readonly kind: PdfErrorKind) {
    super(`pdf parse error: ${kind}`);
    this.name = "PdfParseError";
  }
}

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const PARSER_LIMITS = {
  /** Plazo del padre; después, SIGKILL. */
  timeoutMs: 10_000,
  /** Montón de V8 del hijo. */
  maxHeapMb: 128,
  /**
   * El montón no cuenta los ArrayBuffer (donde se descomprime un PDF): el vigilante del hijo mide el crecimiento de
   * SU memoria residente. Al ser un proceso por lectura, el exceso es atribuible al documento (413).
   */
  maxRssGrowthMb: 384,
  /** Red del hijo si el padre muere antes de poder matarlo. */
  hardDeadlineMs: 12_000,
};

export interface ParseOptions {
  /** Solo para tests: módulo que exporta `run(bytes)` en lugar del lector real. */
  script?: string;
  timeoutMs?: number;
  maxHeapMb?: number;
  maxRssGrowthMb?: number;
  hardDeadlineMs?: number;
  /** Solo para tests: recibe el PID del hijo. */
  onSpawn?: (pid: number) => void;
}

type ChildMessage = { ok: true; rows: TextRow[] } | { ok: false; kind: PdfErrorKind };

// rutas desde la raíz del proyecto: estos archivos no se empaquetan (ver `outputFileTracingIncludes`)
const extractionDir = () => path.join(process.cwd(), "src", "services", "extraction");
const pdfjsDir = () => path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build");
const HEAP_OOM = /heap out of memory|allocation failed/i;

export function readPdfRows(bytes: Uint8Array, options: ParseOptions = {}): Promise<TextRow[]> {
  if (bytes.byteLength > MAX_PDF_BYTES) return Promise.reject(new PdfParseError("memory"));
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") return Promise.reject(new PdfParseError("invalid"));
  const limits = { ...PARSER_LIMITS, ...options };
  const dir = extractionDir();
  const task = options.script ?? path.join(dir, "pdf-read.mjs");

  return new Promise<TextRow[]>((resolve, reject) => {
    let child: ReturnType<typeof fork>;
    try {
      child = fork(
        path.join(dir, "pdf-child.mjs"),
        [task, String(limits.maxRssGrowthMb), String(limits.hardDeadlineMs), pathToFileURL(path.join(pdfjsDir(), "pdf.mjs")).href],
        {
          execArgv: [
            "--permission",
            `--allow-fs-read=${path.join(dir, "pdf-child.mjs")}`,
            `--allow-fs-read=${path.join(dir, "pdf-watchdog.mjs")}`,
            `--allow-fs-read=${task}`,
            `--allow-fs-read=${pdfjsDir()}`,
            "--allow-worker",
            `--max-old-space-size=${limits.maxHeapMb}`,
            "--disable-warning=SecurityWarning",
          ],
          // sin variables de entorno heredadas; el 4.º descriptor es la tubería de marcas del vigilante
          env: {} as NodeJS.ProcessEnv,
          serialization: "advanced",
          stdio: ["ignore", "ignore", "pipe", "pipe", "ipc"],
        },
      );
    } catch {
      return reject(new PdfParseError("failed"));
    }
    if (child.pid !== undefined) options.onSpawn?.(child.pid);

    let settled = false;
    let timedOut = false;
    let message: ChildMessage | undefined;
    let mark = "";
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => (stderr = (stderr + chunk).slice(-4_000)));
    child.stdio[3]?.on("data", (chunk: Buffer) => (mark += chunk));
    child.stdio[3]?.on("error", () => {});
    child.on("message", (m: ChildMessage) => (message = m));
    child.on("error", () => finish("failed"));

    const finish = (outcome: TextRow[] | PdfErrorKind) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // el hijo no sobrevive a su lectura, haya terminado bien o mal
      try {
        child.kill("SIGKILL");
      } catch {
        // ya había salido
      }
      if (typeof outcome === "string") reject(new PdfParseError(outcome));
      else resolve(outcome);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      finish("timeout");
    }, limits.timeoutMs);

    // la respuesta llega antes de la salida; la salida decide cuando no hubo respuesta
    child.on("exit", (code) => {
      if (message) return finish(message.ok ? message.rows : message.kind);
      if (timedOut || mark.includes("T")) return finish("timeout");
      // marca del vigilante, aborto por montón agotado (código 134, o su mensaje en stderr)
      if (mark.includes("M") || code === 134 || HEAP_OOM.test(stderr)) return finish("memory");
      finish("failed");
    });

    try {
      // Uint8Array plano: pdf.js rechaza un Buffer de Node, y el original del llamante queda intacto
      child.send({ bytes: new Uint8Array(bytes) }, (error) => error && finish("failed"));
    } catch {
      finish("failed");
    }
  });
}
