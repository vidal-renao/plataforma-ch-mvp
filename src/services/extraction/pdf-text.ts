/**
 * Texto de un PDF con su posición. El análisis (CPU y memoria, sobre un archivo no fiable) corre en un SUBPROCESO
 * efímero por documento (`child_process.fork` de `pdf-child.mjs`), con:
 *  - modelo de permisos de Node (`--permission`): solo lee el arranque, el vigilante, la tarea y pdf.js; sin
 *    escritura, sin procesos hijos, sin addons, y sin `node:sqlite` (`--no-experimental-sqlite`: abría archivos
 *    aunque no hubiera permiso de escritura).
 *  - `cwd` en un directorio temporal propio y vacío: con `--allow-worker` (que existe solo para el vigilante) un
 *    worker creado por el hijo hereda lectura sobre el árbol del cwd; con un cwd vacío no ve nada.
 *  - entorno vacío (ninguna clave heredada),
 *  - montón de V8 limitado (`--max-old-space-size`) y un vigilante DENTRO del hijo que mide su RSS cada 50 ms:
 *    no existe una API barata para medir el RSS de otro PID en Windows (`tasklist` tarda 170-460 ms),
 *  - plazo: 10 s en el padre (SIGKILL en `finally`) y plazo duro del vigilante como red si el padre desaparece.
 * Requiere Node >= 24 (modelo de permisos estable). Un PDF escaneado (solo imagen) no produce filas.
 * RIESGOS RESIDUALES ACEPTADOS (a mitigar en la infraestructura, ver `decisions-phase-3.md`): el hijo conserva
 * acceso a la red y puede enviar señales a procesos del mismo usuario del SO (`process.kill`). No es un sandbox.
 */
import { fork } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

export interface TextRow {
  page: number;
  /** Fila completa de izquierda a derecha. */
  text: string;
  /** Trozos separados por huecos de columna. */
  cells: string[];
  /** Normalizada 0..1, origen arriba a la izquierda. */
  box: { x: number; y: number; w: number; h: number };
}

/** `timeout` y `unavailable` son temporales (reintentables); el resto describe el documento. */
export type PdfErrorKind = "timeout" | "unavailable" | "memory" | "invalid" | "encrypted" | "failed";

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
   * SU memoria residente (que ya incluye el montón). Al ser un proceso por lectura, el exceso es atribuible al
   * documento (413). Techo real medido: base (~60 MB) + 384 MB + lo que reserve entre dos sondeos de 50 ms.
   */
  maxRssGrowthMb: 384,
  /** Red del hijo si el padre muere antes de poder matarlo. */
  hardDeadlineMs: 12_000,
};
/** Si el hijo no muere tras el SIGKILL en este plazo, se libera igualmente la lectura. */
const KILL_GRACE_MS = 3_000;

export interface ParseOptions {
  /** Solo para tests: módulo que exporta `run(bytes)` en lugar del lector real. */
  script?: string;
  timeoutMs?: number;
  maxHeapMb?: number;
  maxRssGrowthMb?: number;
  hardDeadlineMs?: number;
  /** Solo para tests: recibe el PID del hijo. */
  onSpawn?: (pid: number) => void;
  /** Solo para tests: argumentos extra de Node (p. ej. una opción desconocida). */
  extraExecArgv?: string[];
}

/** El hijo no es de fiar: su respuesta se valida entera (forma, tipos y tamaños) antes de usarla. */
const kinds = ["timeout", "unavailable", "memory", "invalid", "encrypted", "failed"] as const;
const text = z.string().max(2_000);
const unit = z.number().min(0).max(1);
const childResult = z.union([
  z.object({
    ok: z.literal(true),
    // 10 páginas x 5000 elementos como máximo en `pdf-read.mjs`
    rows: z
      .array(
        z.object({
          page: z.number().int().min(1).max(10_000),
          text,
          cells: z.array(text).max(200),
          box: z.object({ x: unit, y: unit, w: unit, h: unit }),
        }),
      )
      .max(50_000),
  }),
  z.object({ ok: z.literal(false), kind: z.enum(kinds) }),
]);

// rutas desde la raíz del proyecto: estos archivos no se empaquetan (ver `outputFileTracingIncludes`)
const extractionDir = () => path.join(process.cwd(), "src", "services", "extraction");
const pdfjsDir = () => path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build");
const HEAP_OOM = /heap out of memory|allocation failed/i;

export interface ChildExit {
  /** El hijo llegó a ejecutar el arranque (si no, es de configuración: Node antiguo, archivo ausente...). */
  ready: boolean;
  timedOut: boolean;
  /** Marca del vigilante: `M` memoria, `T` plazo. */
  mark: string;
  code: number | null;
  signal: string | null;
  stderr: string;
}

/** Qué significa que el hijo haya terminado sin dar una respuesta válida. */
export function classifyExit({ ready, timedOut, mark, code, signal, stderr }: ChildExit): PdfErrorKind {
  if (timedOut || mark.includes("T")) return "timeout";
  // marca del vigilante o aborto por montón agotado (134 en Windows, SIGABRT en POSIX, o su mensaje en stderr)
  if (mark.includes("M") || signal === "SIGABRT" || code === 134 || HEAP_OOM.test(stderr)) return "memory";
  // murió antes de arrancar, o lo mató el sistema sin que el vigilante lo pidiera (p. ej. el OOM-killer):
  // es de la máquina, no del documento
  if (!ready || signal) return "unavailable";
  return "failed";
}

export function readPdfRows(bytes: Uint8Array, options: ParseOptions = {}): Promise<TextRow[]> {
  if (bytes.byteLength > MAX_PDF_BYTES) return Promise.reject(new PdfParseError("memory"));
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") return Promise.reject(new PdfParseError("invalid"));
  const limits = { ...PARSER_LIMITS, ...options };
  const dir = extractionDir();
  const task = options.script ?? path.join(dir, "pdf-read.mjs");

  return new Promise<TextRow[]>((resolve, reject) => {
    // directorio de trabajo propio, vacío y único por lectura
    let cwd: string;
    let child: ReturnType<typeof fork>;
    try {
      cwd = mkdtempSync(path.join(os.tmpdir(), "pdfread-"));
    } catch {
      return reject(new PdfParseError("unavailable"));
    }
    try {
      child = fork(
        path.join(dir, "pdf-child.mjs"),
        [task, String(limits.maxRssGrowthMb), String(limits.hardDeadlineMs), pathToFileURL(path.join(pdfjsDir(), "pdf.mjs")).href],
        {
          cwd,
          execArgv: [
            "--permission",
            `--allow-fs-read=${path.join(dir, "pdf-child.mjs")}`,
            `--allow-fs-read=${path.join(dir, "pdf-watchdog.mjs")}`,
            `--allow-fs-read=${task}`,
            `--allow-fs-read=${pdfjsDir()}`,
            "--allow-worker",
            "--no-experimental-sqlite",
            `--max-old-space-size=${limits.maxHeapMb}`,
            "--disable-warning=SecurityWarning",
            ...(options.extraExecArgv ?? []),
          ],
          // sin variables de entorno heredadas; el 4.º descriptor es la tubería de marcas del vigilante
          env: {} as NodeJS.ProcessEnv,
          serialization: "advanced",
          stdio: ["ignore", "ignore", "pipe", "pipe", "ipc"],
        },
      );
    } catch {
      rmSync(cwd, { recursive: true, force: true });
      return reject(new PdfParseError("unavailable"));
    }
    if (child.pid !== undefined) options.onSpawn?.(child.pid);

    let done = false;
    let ready = false;
    let timedOut = false;
    let violation = false;
    let mark = "";
    let stderr = "";
    const received: unknown[] = [];
    let grace: NodeJS.Timeout | undefined;

    const kill = () => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ya había salido
      }
    };
    // La lectura (y con ella el turno del llamante) termina SOLO con el hijo muerto y su cwd borrado.
    const complete = (outcome: TextRow[] | PdfErrorKind) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      kill();
      try {
        rmSync(cwd, { recursive: true, force: true });
      } catch {
        // un residuo en el directorio temporal no cambia el resultado
      }
      if (typeof outcome === "string") reject(new PdfParseError(outcome));
      else resolve(outcome);
    };

    child.stderr?.on("data", (chunk: Buffer) => (stderr = (stderr + chunk).slice(-4_000)));
    child.stderr?.on("error", () => {});
    child.stdio[3]?.on("data", (chunk: Buffer) => (mark += chunk));
    child.stdio[3]?.on("error", () => {});
    child.on("message", (m: unknown) => {
      if (typeof m === "object" && m !== null && "ready" in m) {
        ready = true;
        return;
      }
      received.push(m);
      // una sola respuesta por lectura: un segundo mensaje es un hijo que no se comporta
      if (received.length > 1) {
        violation = true;
        kill();
      }
    });
    // sin proceso (EAGAIN, ENOMEM...) no habrá `close`; con proceso, `error` es de `kill` o `send`
    child.on("error", () => child.pid === undefined && complete("unavailable"));

    const timer = setTimeout(() => {
      // una respuesta que ya llegó no se convierte en timeout: la decide `close`
      if (received.length === 0) timedOut = true;
      kill();
      grace = setTimeout(() => complete(timedOut ? "timeout" : "failed"), KILL_GRACE_MS);
    }, limits.timeoutMs);

    // `close` llega con el proceso muerto y sus tuberías (IPC, marca, stderr) ya vaciadas
    child.on("close", (code, signal) => {
      if (violation) return complete("failed");
      if (timedOut) return complete("timeout");
      if (received.length === 1) {
        const parsed = childResult.safeParse(received[0]);
        if (!parsed.success) return complete("failed");
        return complete(parsed.data.ok ? parsed.data.rows : parsed.data.kind);
      }
      complete(classifyExit({ ready, timedOut, mark, code, signal, stderr }));
    });

    try {
      // Uint8Array plano: pdf.js rechaza un Buffer de Node, y el original del llamante queda intacto
      child.send({ bytes: new Uint8Array(bytes) }, (error) => error && complete("failed"));
    } catch {
      complete("failed");
    }
  });
}
