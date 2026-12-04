/** Sprint Pre-Gate 1 (EARS-SEC-002): frecuencia por usuario y lecturas simultáneas acotadas. */
import { describe, expect, it } from "vitest";
import { BusyError, createRateLimiter, createSemaphore, parserBusy, PARSE_RATE, tooManyRequests, UPLOAD_WAIT_MS, withParserSlot } from "@/lib/rate-limit";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

describe("frecuencia por usuario", () => {
  const limiter = () => {
    let now = 0;
    return { ...createRateLimiter({ limit: 3, windowMs: 60_000, now: () => now }), advance: (ms: number) => (now += ms) };
  };

  it("10 por minuto en producción", () => expect(PARSE_RATE).toEqual({ limit: 10, windowMs: 60_000 }));

  it("rechaza por encima del tope e indica cuándo reintentar", () => {
    const l = limiter();
    expect([l.take("a"), l.take("a"), l.take("a")].every((r) => r.ok)).toBe(true);
    l.advance(20_000);
    expect(l.take("a")).toEqual({ ok: false, retryAfter: 40 });
    // otro usuario no se ve afectado
    expect(l.take("b").ok).toBe(true);
  });

  it("la ventana es deslizante y los rechazos no la alargan", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.take("a");
    for (let i = 0; i < 50; i++) l.take("a");
    l.advance(60_000);
    expect(l.take("a").ok).toBe(true);
  });

  it("no acumula usuarios inactivos", () => {
    const l = limiter();
    for (let i = 0; i < 1_500; i++) l.take(`u${i}`);
    l.advance(61_000);
    l.take("z");
    expect(l.size()).toBe(1);
  });

  it("respuesta 429 con Retry-After", async () => {
    const res = tooManyRequests(40);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("40");
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });
});

describe("lecturas simultáneas", () => {
  const gate = () => {
    let open!: () => void;
    const closed = new Promise<void>((resolve) => (open = resolve));
    return { open, closed };
  };

  it("nunca hay más de `max` a la vez; las demás esperan turno", async () => {
    const slots = createSemaphore({ max: 2, maxQueue: 10, waitMs: 5_000 });
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        slots.run(async () => {
          peak = Math.max(peak, ++active);
          await new Promise((r) => setTimeout(r, 20));
          active--;
        }),
      ),
    );
    expect(peak).toBe(2);
  });

  it("cola llena o espera agotada: BusyError", async () => {
    const slots = createSemaphore({ max: 1, maxQueue: 1, waitMs: 30 });
    const { open, closed } = gate();
    const first = slots.run(() => closed);
    const queued = slots.run(async () => "tarde");
    await expect(slots.run(async () => "sobra")).rejects.toBeInstanceOf(BusyError);
    await expect(queued).rejects.toBeInstanceOf(BusyError);
    open();
    await first;
    await expect(slots.run(async () => "libre")).resolves.toBe("libre");
  });

  it("un fallo libera el turno", async () => {
    const slots = createSemaphore({ max: 1, maxQueue: 0, waitMs: 10 });
    await expect(slots.run(async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    await expect(slots.run(async () => 1)).resolves.toBe(1);
  });
});

describe("aislamiento entre usuarios", () => {
  it("un usuario no puede ocupar todos los turnos ni llenar la cola", async () => {
    let open!: () => void;
    const closed = new Promise<void>((resolve) => (open = resolve));
    const started: string[] = [];
    const job = (name: string) => async () => {
      started.push(name);
      await closed;
    };
    const mine = [1, 2, 3].map((n) => withParserSlot("ana", job(`ana${n}`)));
    await expect(withParserSlot("ana", job("ana4"))).rejects.toBeInstanceOf(BusyError);
    const other = withParserSlot("bob", job("bob"));
    await new Promise((r) => setTimeout(r, 20));
    // el segundo turno queda libre para otra persona
    expect(started).toEqual(["ana1", "bob"]);
    open();
    await Promise.all([...mine, other]);
    expect(started).toHaveLength(4);
  });
});

describe("saturación y espera de la subida", () => {
  it("turno ocupado: 503 con Retry-After (el 429 es solo de frecuencia)", async () => {
    const res = parserBusy();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(await res.json()).toEqual({ error: "busy" });
  });

  it("una subida espera más que un análisis manual por el turno del usuario", async () => {
    expect(UPLOAD_WAIT_MS).toBeGreaterThanOrEqual(15_000);
    let release!: () => void;
    const slow = withParserSlot("carla", () => new Promise<void>((resolve) => (release = resolve)));
    // el plazo corto del análisis se agota; el largo de la subida llega a tiempo
    await expect(withParserSlot("carla", async () => "análisis", { waitMs: 30 })).rejects.toBeInstanceOf(BusyError);
    const upload = withParserSlot("carla", async () => "subida", { waitMs: 2_000 });
    setTimeout(() => release(), 60);
    await slow;
    await expect(upload).resolves.toBe("subida");
  });
});

describe("mensajes", () => {
  it("todos los códigos en DE/EN/ES", () => {
    for (const m of [de, en, es]) {
      expect(Object.keys(m.parse).sort()).toEqual(["busy", "encrypted_pdf", "invalid_pdf", "parse_memory", "parse_timeout", "parser_budget", "parser_unavailable", "rate_limited", "unreadable"]);
    }
  });
});
