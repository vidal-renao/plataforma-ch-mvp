/**
 * Gate 1: recuperación de contraseña. Salida para quien quede bloqueado por el hook de fuerza bruta, sin abrir
 * otra puerta: solo una sesión RECIENTE abierta por el enlace del email cambia la contraseña (una sesión robada de
 * un inicio de sesión normal no), y las peticiones de enlace tienen límite (spam a terceros).
 */
import { describe, expect, it } from "vitest";
import { createMemoryStore, guardReset, RESET_BUDGET, type BudgetStore } from "@/lib/parser-budget";
import { isRecentRecovery, RECOVERY_MAX_AGE_S, safeRecoveryLocale } from "@/lib/supabase/recovery";

const SECRET = "secreto-de-prueba-con-longitud-suficiente";
const env = { TRUSTED_IP_HEADER: "x-vercel-forwarded-for", ABUSE_KEY_SECRET: SECRET };
const from = (ip: string) => new Headers({ "x-vercel-forwarded-for": ip });

describe("sesión de recuperación", () => {
  const now = 1_800_000_000;
  it("solo la abierta por el enlace del email (otp) y reciente", () => {
    expect(isRecentRecovery([{ method: "otp", timestamp: now - 60 }], now)).toBe(true);
    expect(isRecentRecovery([{ method: "recovery", timestamp: now - 60 }], now)).toBe(true);
    expect(isRecentRecovery([{ method: "otp", timestamp: now - RECOVERY_MAX_AGE_S - 1 }], now)).toBe(false);
    expect(isRecentRecovery([{ method: "password", timestamp: now - 1 }], now)).toBe(false);
    expect(isRecentRecovery([], now)).toBe(false);
    expect(isRecentRecovery(undefined, now)).toBe(false);
    expect(isRecentRecovery("otp", now)).toBe(false);
    expect(isRecentRecovery([{ method: "otp", timestamp: now + 3600 }], now)).toBe(false);
  });

  it("el idioma de la redirección solo puede ser uno conocido (sin redirección abierta)", () => {
    expect(safeRecoveryLocale("de")).toBe("de");
    expect(safeRecoveryLocale("//evil.test")).toBe("de");
    expect(safeRecoveryLocale(null)).toBe("de");
  });
});

describe("límite de enlaces de recuperación", () => {
  it("por email: a partir del límite, 'limited' (también para emails inexistentes: sin enumeración)", async () => {
    const store = createMemoryStore();
    const results: string[] = [];
    for (let i = 0; i <= RESET_BUDGET.email; i++) results.push((await guardReset(from(`10.0.${i}.1`), "Ana@Example.test ", store, env)).status);
    expect(results).toEqual([...Array(RESET_BUDGET.email).fill("ok"), "limited"]);
    expect((await guardReset(from("10.9.9.9"), "ana@example.test", store, env)).status).toBe("limited");
  });

  it("por IP: muchos emails desde la misma IP", async () => {
    const store = createMemoryStore();
    const results: string[] = [];
    for (let i = 0; i <= RESET_BUDGET.ip; i++) results.push((await guardReset(from("198.51.100.9"), `p${i}@example.test`, store, env)).status);
    expect(results).toEqual([...Array(RESET_BUDGET.ip).fill("ok"), "limited"]);
  });

  it("almacén caído o configuración incompleta: 'unavailable'", async () => {
    const broken: BudgetStore = { take: async () => Promise.reject(new Error("db")), settle: async () => {} };
    expect((await guardReset(from("198.51.100.8"), "x@example.test", broken, env)).status).toBe("unavailable");
    expect((await guardReset(from("198.51.100.8"), "x@example.test", createMemoryStore(), { VERCEL_ENV: "production" })).status).toBe("unavailable");
  });
});
