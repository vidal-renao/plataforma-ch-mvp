/** Gate 1, bloqueador 2 (EARS-SEC-002): presupuesto de tiempo de lector por usuario, IP y subred. */
import { describe, expect, it } from "vitest";
import {
  abuseConfigError,
  signupClosedError,
  allowSignup,
  budgetKey,
  createMemoryStore,
  guardParser,
  PARSER_BUDGET,
  PARSER_RESERVE_MS,
  parserBudgetExceeded,
  parserLimits,
  SIGNUP_BUDGET,
  signupLimits,
  type BudgetStore,
} from "@/lib/parser-budget";
import { PARSER_LIMITS } from "@/services/extraction/pdf-text";
import { BusyError, withParserSlot } from "@/lib/rate-limit";

const clock = (start = 1_000_000) => {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
};
const SECRET = "secreto-de-prueba-con-longitud-suficiente";

describe("claves", () => {
  it("no guardan ni la IP ni el id en claro (nDSG: minimización)", () => {
    const key = budgetKey("ip", "1.2.3.4/32", SECRET);
    expect(key.startsWith("ip:")).toBe(true);
    expect(key).not.toContain("1.2.3.4");
    expect(key).toBe(budgetKey("ip", "1.2.3.4/32", SECRET));
    expect(key).not.toBe(budgetKey("ip", "1.2.3.5/32", SECRET));
  });

  it("por usuario siempre; por equipo y subred solo si hay IP de confianza", () => {
    expect(parserLimits("u1", null, SECRET).map((l) => l.limit)).toEqual([PARSER_BUDGET.userMs]);
    expect(parserLimits("u1", "1.2.3.4", SECRET).map((l) => l.limit)).toEqual([PARSER_BUDGET.userMs, PARSER_BUDGET.ipMs, PARSER_BUDGET.netMs]);
    expect(signupLimits(null, SECRET)).toEqual([]);
    expect(signupLimits("1.2.3.4", SECRET).map((l) => l.limit)).toEqual([SIGNUP_BUDGET.ip, SIGNUP_BUDGET.net]);
  });

  it("la reserva cubre la lectura más larga posible (plazo del padre + gracia del SIGKILL)", () => {
    expect(PARSER_RESERVE_MS).toBeGreaterThanOrEqual(PARSER_LIMITS.timeoutMs + 3_000);
  });
});

describe("configuración en producción (M2, B1)", () => {
  it("en producción exige cabecera de IP y un secreto propio de al menos 32 caracteres", () => {
    expect(abuseConfigError({})).toBeNull();
    expect(abuseConfigError({ NODE_ENV: "development" })).toBeNull();
    expect(abuseConfigError({ VERCEL_ENV: "production", ABUSE_KEY_SECRET: SECRET })).toMatch(/TRUSTED_IP_HEADER/);
    expect(abuseConfigError({ VERCEL_ENV: "production", TRUSTED_IP_HEADER: "x-vercel-forwarded-for" })).toMatch(/ABUSE_KEY_SECRET/);
    expect(abuseConfigError({ VERCEL_ENV: "production", TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: "corto" })).toMatch(/ABUSE_KEY_SECRET/);
    expect(abuseConfigError({ VERCEL_ENV: "production", TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: SECRET })).toBeNull();
  });

  it("N2: también en previews de Vercel y en cualquier build de producción (next start), no solo en VERCEL_ENV=production", () => {
    for (const env of [{ VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { NODE_ENV: "production" }]) {
      expect(abuseConfigError(env)).toMatch(/TRUSTED_IP_HEADER/);
      expect(abuseConfigError({ ...env, TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: SECRET })).toBeNull();
    }
  });

  it("N1: comprueba en Supabase que el alta pública está cerrada; sin respuesta clara, error", async () => {
    const answer = (body: unknown, ok = true) => (async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })) as typeof fetch;
    const args = ["http://127.0.0.1:54321", "anon"] as const;
    expect(await signupClosedError(...args, answer({ disable_signup: true }))).toBeNull();
    expect(await signupClosedError(...args, answer({ disable_signup: false }))).toMatch(/signup/i);
    expect(await signupClosedError(...args, answer({}))).toMatch(/signup/i);
    expect(await signupClosedError(...args, answer({ disable_signup: true }, false))).toMatch(/signup/i);
    expect(await signupClosedError(...args, (async () => { throw new Error("down"); }) as typeof fetch)).toMatch(/signup/i);
  });
});

describe("almacén en memoria (misma semántica que Postgres)", () => {
  it("reserva solo si cabe; el rechazo no cobra; Retry-After hasta que vuelve a caber (B4)", async () => {
    const c = clock();
    const store = createMemoryStore(c.now);
    const limits = [{ key: "user:a", limit: 1_000 }];
    expect((await store.take(limits, 300, 60_000)).retryAfter).toBe(0);
    c.advance(10_000);
    expect((await store.take(limits, 300, 60_000)).retryAfter).toBe(0);
    c.advance(10_000);
    expect((await store.take(limits, 300, 60_000)).retryAfter).toBe(0);
    // 900 usados: 300 más no caben; caben cuando caduquen las DOS primeras reservas (no solo la primera)
    const blocked = await store.take(limits, 300, 60_000);
    expect(blocked.retryAfter).toBe(40);
    c.advance(39_000);
    expect((await store.take(limits, 300, 60_000)).retryAfter).toBeGreaterThan(0);
    c.advance(1_000);
    expect((await store.take(limits, 300, 60_000)).retryAfter).toBe(0);
  });

  it("el ajuste sustituye la reserva por el consumo real", async () => {
    const store = createMemoryStore();
    const limits = [{ key: "user:a", limit: 1_000 }];
    const { ids } = await store.take(limits, 1_000, 60_000);
    expect((await store.take(limits, 1, 60_000)).retryAfter).toBeGreaterThan(0);
    await store.settle(ids, 10);
    expect((await store.take(limits, 1, 60_000)).retryAfter).toBe(0);
  });

  it("cuentas distintas desde la misma /24 agotan juntas el presupuesto de la subred", async () => {
    const store = createMemoryStore();
    const window = PARSER_BUDGET.windowMs;
    let accepted = 0;
    for (let i = 0; i < 20; i++) {
      // cada cuenta, desde una IP distinta de la misma /24, intenta tres lecturas de 10 s
      const limits = parserLimits(`cuenta-${i}`, `9.9.9.${i + 1}`, SECRET);
      for (let read = 0; read < 3; read++) if ((await store.take(limits, 10_000, window)).retryAfter === 0) accepted++;
    }
    expect(accepted).toBe(PARSER_BUDGET.netMs / 10_000);
    expect((await store.take(parserLimits("otra", "8.8.8.8", SECRET), 10_000, window)).retryAfter).toBe(0);
  });

  it("IPv6: rotar dentro del /48 no da cupo nuevo", async () => {
    const store = createMemoryStore();
    let accepted = 0;
    for (let i = 0; i < 100; i++) {
      const ip = `2001:0db8:0001:${i.toString(16).padStart(4, "0")}:0000:0000:0000:0001`;
      if ((await store.take(parserLimits(`v6-${i}`, ip, SECRET), 10_000, PARSER_BUDGET.windowMs)).retryAfter === 0) accepted++;
    }
    expect(accepted).toBe(PARSER_BUDGET.netMs / 10_000);
  });
});

describe("reserva y ajuste de cada lectura", () => {
  const guard = (store: BudgetStore, user: string, c?: ReturnType<typeof clock>) =>
    guardParser(store, user, null, { secret: SECRET, ...(c ? { now: c.now } : {}) });

  it("A2: reserva al comprobar, así que las lecturas en cola no pasan todas", async () => {
    const store = createMemoryStore();
    const results = await Promise.all(Array.from({ length: 10 }, () => guard(store, "u1")));
    expect(results.filter((r) => r.retryAfter === 0)).toHaveLength(Math.floor(PARSER_BUDGET.userMs / PARSER_RESERVE_MS));
  });

  it("ajusta al tiempo ocupado en el lector, también si la lectura falla", async () => {
    const c = clock();
    const store = createMemoryStore(c.now);
    const first = await guard(store, "u2", c);
    await expect(
      withParserSlot("u2", async () => {
        c.advance(10_000);
        throw new Error("timeout");
      }, { charge: first.charge, now: c.now }),
    ).rejects.toThrow("timeout");
    // 10 s reales cobrados (no 15 s de reserva): caben 3 reservas más de 15 s, no 4
    let accepted = 0;
    for (let i = 0; i < 5; i++) if ((await guard(store, "u2", c)).retryAfter === 0) accepted++;
    expect(accepted).toBe(3);
  });

  it("una reserva que no llega a leer se devuelve (settle idempotente)", async () => {
    const store = createMemoryStore();
    const { charge } = await guard(store, "u3");
    await charge.settle(0);
    await charge.settle(5_000);
    for (let i = 0; i < 4; i++) expect((await guard(store, "u3")).retryAfter).toBe(0);
  });

  it("M1: un ajuste colgado no retiene el turno global (se cobra fuera del turno y con plazo)", async () => {
    const hanging: BudgetStore = { take: async () => ({ retryAfter: 0, ids: ["x"] }), settle: () => new Promise(() => {}) };
    const reads = await Promise.allSettled(
      ["h1", "h2", "h3", "h4"].map(async (user) => {
        const { charge } = await guardParser(hanging, user, null, { secret: SECRET, settleTimeoutMs: 50 });
        return withParserSlot(user, async () => "filas", { charge });
      }),
    );
    expect(reads.every((r) => r.status === "fulfilled")).toBe(true);
    // y otro usuario entra sin esperar turno
    await expect(withParserSlot("h5", async () => "ok", { waitMs: 100 })).resolves.toBe("ok");
    void BusyError;
  });

  it("un fallo del almacén al ajustar no cambia el resultado de la lectura", async () => {
    const broken: BudgetStore = { take: async () => ({ retryAfter: 0, ids: ["x"] }), settle: async () => Promise.reject(new Error("db caída")) };
    const { charge } = await guardParser(broken, "u4", null, { secret: SECRET });
    await expect(withParserSlot("u4", async () => "filas", { charge })).resolves.toBe("filas");
  });

  it("si el almacén no responde al reservar, se rechaza (cerrado), no se deja pasar", async () => {
    const broken: BudgetStore = { take: async () => Promise.reject(new Error("db caída")), settle: async () => {} };
    await expect(guardParser(broken, "u5", null, { secret: SECRET })).rejects.toThrow();
  });

  it("429 parser_budget con Retry-After", async () => {
    const res = parserBudgetExceeded(42);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(await res.json()).toEqual({ error: "parser_budget" });
  });
});

describe("altas por IP (el registro corre en el servidor)", () => {
  const from = (ip: string) => new Headers({ "x-vercel-forwarded-for": ip });
  const env = { TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: SECRET };

  it("A1: altas simultáneas desde la misma IP no superan el límite", async () => {
    const store = createMemoryStore();
    const results = await Promise.all(Array.from({ length: 30 }, () => allowSignup(from("7.7.7.7"), store, env)));
    expect(results.filter((r) => r === "ok")).toHaveLength(SIGNUP_BUDGET.ip);
    expect(results.filter((r) => r === "limited")).toHaveLength(30 - SIGNUP_BUDGET.ip);
  });

  it("sin IP de confianza no limita (desarrollo); otra IP tiene su propio cupo", async () => {
    const store = createMemoryStore();
    expect(await allowSignup(new Headers(), store, { ABUSE_KEY_SECRET: SECRET })).toBe("ok");
    expect(await allowSignup(from("7.7.7.8"), store, env)).toBe("ok");
  });

  it("B6: almacén caído o configuración incompleta → 'unavailable' (nunca 500 ni 'demasiadas cuentas')", async () => {
    const broken: BudgetStore = { take: async () => Promise.reject(new Error("db")), settle: async () => {} };
    expect(await allowSignup(from("6.6.6.6"), broken, env)).toBe("unavailable");
    expect(await allowSignup(from("6.6.6.6"), createMemoryStore(), { TRUSTED_IP_HEADER: "x-vercel-forwarded-for" })).toBe("unavailable");
    expect(await allowSignup(new Headers(), createMemoryStore(), { VERCEL_ENV: "production" })).toBe("unavailable");
  });

  it("N3: con cabecera de confianza configurada pero sin IP válida, el alta se rechaza (nunca sin límite)", async () => {
    const store = createMemoryStore();
    for (const value of [null, "", "::1", "0.0.0.0", "fe80::1%eth0", "basura"]) {
      const headers = new Headers(value === null ? {} : { "x-vercel-forwarded-for": value });
      expect(await allowSignup(headers, store, env)).toBe("unavailable");
    }
  });
});
