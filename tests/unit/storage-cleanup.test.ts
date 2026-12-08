/** Gate 1 (revisión Opus B2): limpieza periódica de objetos subidos y nunca registrados. */
import { describe, expect, it, vi } from "vitest";
import { cleanupOrphans, cronAuthorized, cronConfigError, ORPHAN_MAX_AGE_S } from "@/services/ingestion/storage-cleanup";

describe("autorización del cron", () => {
  const secret = "s".repeat(32);
  it("exige el secreto exacto en Authorization: Bearer", () => {
    expect(cronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorized(`Bearer ${secret}x`, secret)).toBe(false);
    expect(cronAuthorized(secret, secret)).toBe(false);
    expect(cronAuthorized(null, secret)).toBe(false);
  });
  it("sin secreto configurado (o corto) no se autoriza nada", () => {
    expect(cronAuthorized("Bearer ", "")).toBe(false);
    expect(cronAuthorized("Bearer undefined", undefined)).toBe(false);
    expect(cronAuthorized("Bearer corto", "corto")).toBe(false);
  });
});

describe("configuración", () => {
  it("fuera de `next dev` exige CRON_SECRET de 16 caracteres o más (sin él, la limpieza nunca correría)", () => {
    expect(cronConfigError({ NODE_ENV: "development" })).toBeNull();
    expect(cronConfigError({ NODE_ENV: "production" })).toMatch(/CRON_SECRET/);
    expect(cronConfigError({ VERCEL_ENV: "preview", CRON_SECRET: "corto" })).toMatch(/CRON_SECRET/);
    expect(cronConfigError({ VERCEL_ENV: "production", CRON_SECRET: "x".repeat(16) })).toBeNull();
  });
});

describe("limpieza de huérfanos", () => {
  it("plazo de 24 h: más que la vida de la URL firmada (2 h)", () => {
    expect(ORPHAN_MAX_AGE_S).toBe(86_400);
  });

  it("borra por lotes de 100 hasta que no quedan", async () => {
    const pages = [Array.from({ length: 100 }, (_, i) => `u/${i}`), ["u/x"], []];
    const list = vi.fn(async () => pages.shift() ?? []);
    const remove = vi.fn(async (paths: string[]) => paths.length);
    const release = vi.fn(async () => {});
    expect(await cleanupOrphans({ list, remove, release })).toBe(101);
    expect(list).toHaveBeenCalledWith(ORPHAN_MAX_AGE_S, 100);
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("se detiene tras un número máximo de lotes (no entra en bucle si un borrado no surte efecto)", async () => {
    const list = vi.fn(async () => Array.from({ length: 100 }, (_, i) => `u/${i}`));
    const remove = vi.fn(async (paths: string[]) => paths.length);
    const release = vi.fn(async () => {});
    await cleanupOrphans({ list, remove, release, maxBatches: 3 });
    expect(remove).toHaveBeenCalledTimes(3);
  });

  it("revisión Opus B3: si un lote no borra nada, se detiene y no cuenta lo no borrado", async () => {
    const list = vi.fn(async () => Array.from({ length: 100 }, (_, i) => `u/${i}`));
    const remove = vi.fn(async () => 0);
    const release = vi.fn(async () => {});
    expect(await cleanupOrphans({ list, remove, release })).toBe(0);
    expect(remove).toHaveBeenCalledOnce();
  });

  it("M3: tras borrar libera las reclamaciones de ese lote; si el borrado falla, NO se liberan (se reintentan)", async () => {
    const release = vi.fn(async () => {});
    const pages = [["u/a", "u/b"], []];
    await cleanupOrphans({ list: async () => pages.shift() ?? [], remove: async (p) => p.length, release });
    expect(release).toHaveBeenCalledExactlyOnceWith(["u/a", "u/b"]);

    const kept = vi.fn(async () => {});
    await expect(cleanupOrphans({ list: async () => ["u/a"], remove: async (): Promise<number> => { throw new Error("storage"); }, release: kept })).rejects.toThrow(/storage/);
    expect(kept).not.toHaveBeenCalled();
  });

  it("un fallo al borrar se propaga (el cron lo registra y reintenta al día siguiente)", async () => {
    const release = vi.fn(async () => {});
    await expect(cleanupOrphans({ list: async () => ["u/a"], remove: async (): Promise<number> => { throw new Error("storage"); }, release })).rejects.toThrow(/storage/);
  });
});
