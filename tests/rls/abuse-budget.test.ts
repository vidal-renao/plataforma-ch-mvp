/** Gate 1, bloqueador 2: el presupuesto se reserva de forma atómica en Postgres local y solo service_role lo toca. */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { anon, api, call, serviceKey, signUp } from "./local";

const take = (key: string, limit: number, units = 1) =>
  call("/rest/v1/rpc/abuse_budget_take", serviceKey, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_keys: [key], p_limits: [limit], p_units: units, p_window_ms: 3_600_000 }),
  }).then(async (res) => (await res.json()) as { retry_after: number; ids: number[] });

describe("almacén compartido del presupuesto", () => {
  it("A1: 30 reservas simultáneas con límite 5 → exactamente 5 aceptadas", async () => {
    const key = `signup-ip:${randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 30 }, () => take(key, 5)));
    expect(results.filter((r) => r.retry_after === 0)).toHaveLength(5);
  });

  it("el almacén del servidor reserva, rechaza con Retry-After y ajusta", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = api;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anon;
    process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
    const { postgresStore } = await import("@/lib/parser-budget");
    const store = postgresStore();
    const key = `parse-user:${randomUUID()}`;
    const first = await store.take([{ key, limit: 1_000 }], 1_000, 60_000);
    expect(first.retryAfter).toBe(0);
    const second = await store.take([{ key, limit: 1_000 }], 1, 60_000);
    expect(second.retryAfter).toBeGreaterThan(0);
    await store.settle(first.ids, 10);
    expect((await store.take([{ key, limit: 1_000 }], 1, 60_000)).retryAfter).toBe(0);
  });

  it("un usuario autenticado no puede reservar para otros ni leer los cobros", async () => {
    const user = await signUp();
    const charge = await call("/rest/v1/rpc/abuse_budget_take", user.token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_keys: ["parse-user:ajeno"], p_limits: [1], p_units: 600000, p_window_ms: 600000 }),
    });
    expect(charge.ok).toBe(false);
    const read = await call("/rest/v1/abuse_charges?select=key", user.token);
    expect(read.ok).toBe(false);
  });

  it("M4: el alta pública de GoTrue está cerrada (solo el servidor crea cuentas)", async () => {
    const res = await call("/auth/v1/signup", anon, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: `${randomUUID()}@example.test`, password: randomUUID() }),
    });
    expect(res.ok).toBe(false);
  });
});
