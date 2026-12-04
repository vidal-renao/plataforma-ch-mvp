/**
 * Gate 1, bloqueador 2 (EARS-SEC-002): presupuesto de TIEMPO DE LECTOR por usuario, equipo (IP) y subred, en una
 * ventana deslizante, y de altas por IP. Con registro abierto, el límite por usuario no basta: muchas cuentas
 * desde la misma red comparten el de su IP y su subred.
 * - Al entrar en la ruta se RESERVA, de forma atómica en Postgres (bloqueo por clave), lo que puede costar la
 *   lectura más larga (`PARSER_RESERVE_MS`); al terminar se AJUSTA al tiempo real que la lectura ocupó un turno
 *   global, medido por el padre (el hijo no es de fiar para informar de su consumo), con cualquier resultado.
 *   Así ni las peticiones en cola ni varias instancias pueden pasar todas a la vez.
 * - El ajuste se hace fuera del turno y con plazo: una base lenta no bloquea el lector. Si falla, queda la
 *   reserva (más cara que el consumo real): el error es a favor del límite.
 * - Almacén compartido en Postgres (`abuse_charges`, solo service_role). Las claves son HMAC: la base no guarda
 *   IP ni id en claro; retención máxima 1 h.
 * Cifras revisables por el propietario.
 */
import { createHmac } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { abuseConfigError, abuseSecret, type AbuseEnv } from "./abuse-config";
import { clientIp, networkOf } from "./client-ip";

export { abuseConfigError, signupClosedError } from "./abuse-config";

export const PARSER_BUDGET = { windowMs: 10 * 60_000, userMs: 60_000, ipMs: 180_000, netMs: 600_000 };
/** Lo más que puede durar una lectura: plazo del padre (10 s) + gracia tras el SIGKILL (3 s) + margen. */
export const PARSER_RESERVE_MS = 15_000;
/** Altas de cuenta por IP: el registro corre en el servidor, así que el límite por IP de Supabase no ve al cliente. */
export const SIGNUP_BUDGET = { windowMs: 60 * 60_000, ip: 5, net: 20 };
const SETTLE_TIMEOUT_MS = 2_000;
const MAX_UNITS = 600_000;

export interface Limit {
  key: string;
  limit: number;
}
export interface BudgetStore {
  /** Reserva `units` en todas las claves solo si caben; si no, segundos hasta que quepan. */
  take(limits: Limit[], units: number, windowMs: number): Promise<{ retryAfter: number; ids: string[] }>;
  /** Sustituye una reserva por el consumo real. */
  settle(ids: string[], units: number): Promise<void>;
}
/** Ajuste de una reserva: una sola vez, con plazo, sin errores hacia la lectura. */
export interface BudgetCharge {
  settle(units: number): Promise<void>;
}

/** Clave seudónima: `ámbito:HMAC(valor)`. */
export function budgetKey(scope: string, value: string, key: string = abuseSecret(process.env)): string {
  return `${scope}:${createHmac("sha256", key).update(`${scope}|${value}`).digest("base64url").slice(0, 32)}`;
}

export function parserLimits(userId: string, ip: string | null, key?: string): Limit[] {
  const limits = [{ key: budgetKey("parse-user", userId, key), limit: PARSER_BUDGET.userMs }];
  if (!ip) return limits;
  const { host, net } = networkOf(ip);
  return [...limits, { key: budgetKey("parse-ip", host, key), limit: PARSER_BUDGET.ipMs }, { key: budgetKey("parse-net", net, key), limit: PARSER_BUDGET.netMs }];
}

export function signupLimits(ip: string | null, key?: string): Limit[] {
  if (!ip) return [];
  const { host, net } = networkOf(ip);
  return [{ key: budgetKey("signup-ip", host, key), limit: SIGNUP_BUDGET.ip }, { key: budgetKey("signup-net", net, key), limit: SIGNUP_BUDGET.net }];
}

const clamp = (units: number) => Math.min(MAX_UNITS, Math.max(0, Math.round(units)));

/** Para tests: misma semántica que `abuse_budget_take` / `abuse_budget_settle`. JavaScript no se intercala dentro de `take`. */
export function createMemoryStore(now: () => number = Date.now): BudgetStore {
  const charges = new Map<string, { id: string; at: number; units: number }>();
  let next = 0;
  return {
    async take(limits, units, windowMs) {
      const at = now();
      for (const [id, c] of charges) if (at - c.at >= 60 * 60_000) charges.delete(id);
      let wait = 0;
      for (const { key, limit } of limits) {
        const live = [...charges.values()].filter((c) => c.id.startsWith(`${key}#`) && at - c.at < windowMs).sort((a, b) => a.at - b.at);
        const need = live.reduce((sum, c) => sum + c.units, 0) + units - limit;
        if (need <= 0) continue;
        let freed = 0;
        const expiring = live.find((c) => (freed += c.units) >= need);
        wait = Math.max(wait, expiring ? Math.max(1, Math.ceil((expiring.at + windowMs - at) / 1_000)) : Math.ceil(windowMs / 1_000));
      }
      if (wait > 0) return { retryAfter: wait, ids: [] };
      const ids = limits.map(({ key }) => `${key}#${next++}`);
      for (const id of ids) charges.set(id, { id, at, units });
      return { retryAfter: 0, ids };
    },
    async settle(ids, units) {
      for (const id of ids) {
        const c = charges.get(id);
        if (c) c.units = units;
      }
    },
  };
}

/** Almacén compartido entre instancias: funciones de `20261204000000_abuse_budget.sql` con service_role. */
export function postgresStore(): BudgetStore {
  return {
    async take(limits, units, windowMs) {
      const { data, error } = await adminClient()
        .rpc("abuse_budget_take", {
          p_keys: limits.map((l) => l.key),
          p_limits: limits.map((l) => Math.round(l.limit)),
          p_units: Math.max(1, clamp(units)),
          p_window_ms: windowMs,
        })
        .abortSignal(AbortSignal.timeout(SETTLE_TIMEOUT_MS));
      const result = data as { retry_after?: unknown; ids?: unknown } | null;
      if (error || typeof result?.retry_after !== "number" || !Array.isArray(result.ids)) throw new Error("budget take failed");
      return { retryAfter: result.retry_after, ids: result.ids.map(String) };
    },
    async settle(ids, units) {
      const { error } = await adminClient()
        .rpc("abuse_budget_settle", { p_ids: ids.map(Number), p_units: clamp(units) })
        .abortSignal(AbortSignal.timeout(SETTLE_TIMEOUT_MS));
      if (error) throw new Error("budget settle failed");
    },
  };
}

const shared = globalThis as typeof globalThis & { abuseStore?: BudgetStore };
export const defaultStore = () => (shared.abuseStore ??= postgresStore());

function chargeFor(store: BudgetStore, ids: string[], timeoutMs: number): BudgetCharge {
  let done = false;
  return {
    async settle(units) {
      if (done || ids.length === 0) return;
      done = true;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), timeoutMs)));
      try {
        await Promise.race([store.settle(ids, clamp(units)), timeout]);
      } catch {
        // queda la reserva, mayor que el consumo real: el error es a favor del límite
        console.warn("abuse budget: settle failed; the reservation stays");
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Reserva el presupuesto del lector y devuelve con qué ajustarlo. Si el almacén no responde, lanza: el llamante
 * responde 503 (cerrado), no deja pasar.
 */
export async function guardParser(
  store: BudgetStore,
  userId: string,
  ip: string | null,
  options: { now?: () => number; secret?: string; settleTimeoutMs?: number } = {},
): Promise<{ retryAfter: number; charge: BudgetCharge }> {
  const limits = parserLimits(userId, ip, options.secret ?? abuseSecret(process.env));
  const { retryAfter, ids } = await store.take(limits, PARSER_RESERVE_MS, PARSER_BUDGET.windowMs);
  return { retryAfter, charge: chargeFor(store, ids, options.settleTimeoutMs ?? SETTLE_TIMEOUT_MS) };
}

export const parserBudgetExceeded = (retryAfter: number) =>
  Response.json({ error: "parser_budget" }, { status: 429, headers: { "Retry-After": String(retryAfter) } });

const unavailable = () => Response.json({ error: "parser_unavailable" }, { status: 503, headers: { "Retry-After": "10" } });

/**
 * Para las rutas: `blocked` es la respuesta (429 sin presupuesto, 503 si el almacén no responde o falta
 * configuración de producción: cerrado); si no, `charge` acompaña a la lectura en `withParserSlot` y se devuelve
 * con `settle(0)` si al final no se lee.
 */
export async function gateParser(headers: Headers, userId: string): Promise<{ blocked: Response } | { charge: BudgetCharge }> {
  try {
    if (abuseConfigError(process.env)) return { blocked: unavailable() };
    const { retryAfter, charge } = await guardParser(defaultStore(), userId, clientIp(headers));
    return retryAfter > 0 ? { blocked: parserBudgetExceeded(retryAfter) } : { charge };
  } catch {
    return { blocked: unavailable() };
  }
}

/** Altas por IP y subred: reserva atómica del intento. Almacén caído, configuración incompleta o IP ilegible: `unavailable`. */
export async function allowSignup(
  headers: Headers,
  store: BudgetStore = defaultStore(),
  env: AbuseEnv = process.env,
): Promise<"ok" | "limited" | "unavailable"> {
  try {
    if (abuseConfigError(env)) return "unavailable";
    // sin cabecera de confianza (solo en desarrollo) no hay IP que limitar
    if (!env.TRUSTED_IP_HEADER) return "ok";
    const ip = clientIp(headers, env.TRUSTED_IP_HEADER);
    // N3: cabecera configurada pero sin IP válida: cerrado, nunca un alta sin límite
    if (!ip) {
      console.warn("abuse budget: signup without a valid client IP; refused");
      return "unavailable";
    }
    const limits = signupLimits(ip, abuseSecret(env));
    return (await store.take(limits, 1, SIGNUP_BUDGET.windowMs)).retryAfter > 0 ? "limited" : "ok";
  } catch {
    return "unavailable";
  }
}

/**
 * Intentos de inicio de sesión (fuerza bruta). La acción de servidor llama a Supabase desde el servidor, así que
 * el límite por IP de Supabase ve la IP del servidor, no la del cliente. Por cuenta (frena la fuerza bruta
 * distribuida; alto para que bloquear a otro cueste), por IP y por subred. Un acceso correcto devuelve su intento
 * (`settle(0)`): solo cuentan los fallos. Cifras revisables.
 */
export const SIGNIN_BUDGET = { windowMs: 15 * 60_000, account: 50, ip: 20, net: 100 };

export function signinLimits(email: string, ip: string | null, key?: string): Limit[] {
  const limits = [{ key: budgetKey("signin-account", email.trim().toLowerCase(), key), limit: SIGNIN_BUDGET.account }];
  if (!ip) return limits;
  const { host, net } = networkOf(ip);
  return [...limits, { key: budgetKey("signin-ip", host, key), limit: SIGNIN_BUDGET.ip }, { key: budgetKey("signin-net", net, key), limit: SIGNIN_BUDGET.net }];
}

/** Reserva un intento de una acción de cuenta; `unavailable` si no se puede comprobar (cerrado). */
async function guardAttempt(
  headers: Headers,
  limitsFor: (ip: string | null, key: string) => Limit[],
  windowMs: number,
  store: BudgetStore,
  env: AbuseEnv,
): Promise<{ status: "ok"; charge: BudgetCharge } | { status: "limited" | "unavailable" }> {
  try {
    if (abuseConfigError(env)) return { status: "unavailable" };
    const ip = env.TRUSTED_IP_HEADER ? clientIp(headers, env.TRUSTED_IP_HEADER) : null;
    const { retryAfter, ids } = await store.take(limitsFor(ip, abuseSecret(env)), 1, windowMs);
    return retryAfter > 0 ? { status: "limited" } : { status: "ok", charge: chargeFor(store, ids, SETTLE_TIMEOUT_MS) };
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * Reserva un intento. Sin IP válida se limita solo por cuenta (una cabecera ausente no cierra el acceso a todos);
 * almacén caído o configuración incompleta: `unavailable` (cerrado).
 */
export const guardSignin = (headers: Headers, email: string, store: BudgetStore = defaultStore(), env: AbuseEnv = process.env) =>
  guardAttempt(headers, (ip, key) => signinLimits(email, ip, key), SIGNIN_BUDGET.windowMs, store, env);

/**
 * Enlaces de recuperación: cada uno envía un email, así que se limitan por dirección (spam a un tercero) y por IP
 * y subred (spam a muchos). Cuentan también las direcciones inexistentes: el límite no revela si la cuenta existe.
 */
export const RESET_BUDGET = { windowMs: 60 * 60_000, email: 3, ip: 10, net: 30 };

export function resetLimits(email: string, ip: string | null, key?: string): Limit[] {
  const limits = [{ key: budgetKey("reset-email", email.trim().toLowerCase(), key), limit: RESET_BUDGET.email }];
  if (!ip) return limits;
  const { host, net } = networkOf(ip);
  return [...limits, { key: budgetKey("reset-ip", host, key), limit: RESET_BUDGET.ip }, { key: budgetKey("reset-net", net, key), limit: RESET_BUDGET.net }];
}

export const guardReset = (headers: Headers, email: string, store: BudgetStore = defaultStore(), env: AbuseEnv = process.env) =>
  guardAttempt(headers, (ip, key) => resetLimits(email, ip, key), RESET_BUDGET.windowMs, store, env);

/** Tras recuperar la contraseña, los fallos de la acción contra esa cuenta dejan de contar. */
export async function clearSigninFailures(email: string): Promise<void> {
  try {
    const { error } = await adminClient()
      .from("abuse_charges")
      .delete()
      .eq("key", budgetKey("signin-account", email.trim().toLowerCase()));
    if (error) throw error;
  } catch {
    console.warn("recovery: sign-in failures not cleared");
  }
}
