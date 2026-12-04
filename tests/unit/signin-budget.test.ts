/**
 * Gate 1 (EARS-SEC-002): límite de intentos de inicio de sesión por cuenta, IP y subred. La acción de servidor
 * llama a Supabase desde el servidor, así que el límite por IP de Supabase ve la IP del servidor, no la del cliente.
 */
import { describe, expect, it } from "vitest";
import { createMemoryStore, guardSignin, SIGNIN_BUDGET, signinLimits, type BudgetStore } from "@/lib/parser-budget";

const SECRET = "secreto-de-prueba-con-longitud-suficiente";
const env = { TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: SECRET };
const from = (ip: string) => new Headers({ "x-vercel-forwarded-for": ip });
const email = (i: number) => `persona${i}@example.test`;

describe("intentos de inicio de sesión", () => {
  it("claves seudónimas: ni el email ni la IP en claro; el email sin distinguir mayúsculas ni espacios", () => {
    const keys = signinLimits(" Ana@Example.TEST ", "203.0.113.7", SECRET).map((l) => l.key);
    expect(keys).toHaveLength(3);
    expect(keys.join()).not.toMatch(/ana|example|203\.0\.113/i);
    expect(signinLimits("ana@example.test", null, SECRET)).toEqual([signinLimits(" Ana@Example.TEST ", null, SECRET)[0]]);
  });

  it("muchas cuentas desde la misma IP: a partir del límite por IP, 'limited'", async () => {
    const store = createMemoryStore();
    const results: string[] = [];
    for (let i = 0; i <= SIGNIN_BUDGET.ip; i++) results.push((await guardSignin(from("198.51.100.1"), email(i), store, env)).status);
    expect(results).toEqual([...Array(SIGNIN_BUDGET.ip).fill("ok"), "limited"]);
    // otra red no se ve afectada
    expect((await guardSignin(from("192.0.2.1"), email(0), store, env)).status).toBe("ok");
  });

  it("una cuenta desde muchas IP (fuerza bruta distribuida): a partir del límite por cuenta, 'limited'", async () => {
    const store = createMemoryStore();
    const results: string[] = [];
    for (let i = 0; i <= SIGNIN_BUDGET.account; i++) results.push((await guardSignin(from(`10.${i}.0.1`), email(1), store, env)).status);
    expect(results).toEqual([...Array(SIGNIN_BUDGET.account).fill("ok"), "limited"]);
  });

  it("un acceso correcto devuelve su intento: solo cuentan los fallos", async () => {
    const store = createMemoryStore();
    for (let i = 0; i < SIGNIN_BUDGET.ip * 2; i++) {
      const guard = await guardSignin(from("198.51.100.2"), email(2), store, env);
      expect(guard.status).toBe("ok");
      if (guard.status === "ok") await guard.charge.settle(0);
    }
  });

  it("intentos simultáneos desde la misma IP no superan el límite (reserva atómica)", async () => {
    const store = createMemoryStore();
    const results = await Promise.all(Array.from({ length: SIGNIN_BUDGET.ip + 10 }, (_, i) => guardSignin(from("198.51.100.3"), email(i), store, env)));
    expect(results.filter((r) => r.status === "ok")).toHaveLength(SIGNIN_BUDGET.ip);
  });

  it("sin IP válida se limita solo por cuenta (el acceso no se cierra a todos por una cabecera ausente)", async () => {
    const store = createMemoryStore();
    expect(signinLimits(email(3), null, SECRET)).toHaveLength(1);
    expect((await guardSignin(new Headers(), email(3), store, env)).status).toBe("ok");
    expect((await guardSignin(new Headers(), email(3), store, { ABUSE_KEY_SECRET: SECRET })).status).toBe("ok");
  });

  it("almacén caído o configuración incompleta: 'unavailable' (cerrado)", async () => {
    const broken: BudgetStore = { take: async () => Promise.reject(new Error("db")), settle: async () => {} };
    expect((await guardSignin(from("198.51.100.4"), email(4), broken, env)).status).toBe("unavailable");
    expect((await guardSignin(from("198.51.100.4"), email(4), createMemoryStore(), { VERCEL_ENV: "production" })).status).toBe("unavailable");
  });
});
