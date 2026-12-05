/**
 * Frecuencia por usuario y lecturas de PDF simultáneas, EN MEMORIA del proceso (cada instancia lleva su cuenta).
 * El límite que sí se comparte entre instancias es el presupuesto de tiempo de lector (`parser-budget.ts`),
 * cobrado aquí al soltar el turno.
 */
import type { BudgetCharge } from "./parser-budget";

export const PARSE_RATE = { limit: 10, windowMs: 60_000 };
const PARSE_SLOTS = { max: 2, maxQueue: 8, waitMs: 5_000 };
/** La subida ya guardó el documento y no es interactiva: espera lo que dura una lectura entera. */
export const UPLOAD_WAIT_MS = 20_000;
/** Por usuario: una lectura en marcha y dos esperando; el otro turno queda para los demás. */
const USER_SLOTS = { max: 1, maxQueue: 2, waitMs: 5_000 };
const PRUNE_ABOVE = 1_000;

export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }) {
  const hits = new Map<string, number[]>();
  const recent = (list: number[], at: number) => list.filter((t) => at - t < windowMs);
  return {
    /** Ventana deslizante. Un rechazo no cuenta, así que insistir no alarga el bloqueo. */
    take(key: string): { ok: true } | { ok: false; retryAfter: number } {
      const at = now();
      if (hits.size > PRUNE_ABOVE) {
        for (const [k, list] of hits) if (recent(list, at).length === 0) hits.delete(k);
      }
      const list = recent(hits.get(key) ?? [], at);
      if (list.length >= limit) {
        hits.set(key, list);
        return { ok: false, retryAfter: Math.max(1, Math.ceil((list[0]! + windowMs - at) / 1_000)) };
      }
      hits.set(key, [...list, at]);
      return { ok: true };
    },
    size: () => hits.size,
  };
}

export class BusyError extends Error {
  constructor() {
    super("parser is busy");
    this.name = "BusyError";
  }
}

export function createSemaphore({ max, maxQueue, waitMs }: { max: number; maxQueue: number; waitMs: number }) {
  let active = 0;
  const queue: (() => void)[] = [];
  const acquire = (wait: number) =>
    new Promise<void>((resolve, reject) => {
      if (active < max) {
        active++;
        return resolve();
      }
      if (queue.length >= maxQueue) return reject(new BusyError());
      const turn = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        queue.splice(queue.indexOf(turn), 1);
        reject(new BusyError());
      }, wait);
      queue.push(turn);
    });
  const release = () => {
    const next = queue.shift();
    // el turno pasa directamente al siguiente: `active` no cambia
    if (next) next();
    else active--;
  };
  return {
    idle: () => active === 0 && queue.length === 0,
    /** `wait` sustituye al plazo de espera por turno de esta llamada. */
    async run<T>(task: () => Promise<T>, wait: number = waitMs): Promise<T> {
      await acquire(wait);
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}

/** `sign` es la firma de la subida directa (Gate 1): cada subida pasa por `sign` y `upload`. */
type Bucket = "sign" | "upload" | "analyze" | "extract";
const create = () => ({
  limiters: {
    sign: createRateLimiter(PARSE_RATE),
    upload: createRateLimiter(PARSE_RATE),
    analyze: createRateLimiter(PARSE_RATE),
    extract: createRateLimiter(PARSE_RATE),
  },
  slots: createSemaphore(PARSE_SLOTS),
  users: new Map<string, ReturnType<typeof createSemaphore>>(),
});
// un único estado por proceso, aunque cada ruta se empaquete por separado
const shared = globalThis as typeof globalThis & { parserLimits?: ReturnType<typeof create> };
const state = () => (shared.parserLimits ??= create());

export const tooManyRequests = (retryAfter: number) =>
  Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(retryAfter) } });

/** Sin turno libre a tiempo: es temporal y de la máquina, no del usuario (el 429 es solo de frecuencia). */
export const parserBusy = () => Response.json({ error: "busy" }, { status: 503, headers: { "Retry-After": "5" } });

/** `null` si puede seguir; si no, la respuesta 429. Cada ruta tiene su propio cupo por usuario. */
export function rateLimit(bucket: Bucket, userId: string): Response | null {
  const result = state().limiters[bucket].take(userId);
  return result.ok ? null : tooManyRequests(result.retryAfter);
}

/**
 * Turno propio del usuario y, dentro de él, uno de los globales. Con `charge`, la reserva del presupuesto se
 * ajusta al tiempo ocupado en el turno global (0 si no llegó a leer), con cualquier resultado, FUERA del turno:
 * un almacén lento no retiene el lector.
 */
export async function withParserSlot<T>(
  userId: string,
  task: () => Promise<T>,
  options: { waitMs?: number; charge?: BudgetCharge; now?: () => number } = {},
): Promise<T> {
  const { slots, users } = state();
  const own = users.get(userId) ?? createSemaphore(USER_SLOTS);
  users.set(userId, own);
  const now = options.now ?? Date.now;
  let elapsed = 0;
  const timed = async () => {
    const started = now();
    try {
      return await task();
    } finally {
      elapsed = Math.max(1, now() - started);
    }
  };
  try {
    return await own.run(() => slots.run(timed, options.waitMs), options.waitMs);
  } finally {
    if (own.idle()) users.delete(userId);
    await options.charge?.settle(elapsed);
  }
}
