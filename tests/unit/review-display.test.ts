/** EARS-DOC-002: la propuesta se revisa con el mismo orden y formato que el original. */
import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "@/domain/schemas";
import { amounts, formatChf, formatDate, lineAmounts, orderEntries } from "@/services/review/display";

describe("formato suizo", () => {
  it("fechas dd.mm.aaaa sin desplazamientos de zona horaria", () => {
    expect(formatDate("2026-03-01")).toBe("01.03.2026");
    expect(formatDate("2026-12-31")).toBe("31.12.2026");
  });

  it("importes con apóstrofo de millares y dos decimales", () => {
    expect(formatChf(4200)).toBe("CHF 4'200.00");
    expect(formatChf(349.85)).toBe("CHF 349.85");
    expect(formatChf(1234567.5)).toBe("CHF 1'234'567.50");
    expect(formatChf(-1120)).toBe("CHF -1'120.00");
    expect(formatChf(0)).toBe("CHF 0.00");
  });
});

describe("cantidad e importe de una línea o apunte", () => {
  it("muestra ambos cuando son cosas distintas", () => {
    expect(amounts(120, "hours", "h", 4200)).toEqual(["120 h", "CHF 4'200.00"]);
    expect(amounts(2, "days", "días", null)).toEqual(["2 días"]);
  });

  it("no repite el importe cuando la unidad ya es CHF", () => {
    expect(amounts(349.85, "chf", "CHF", 349.85)).toEqual(["CHF 349.85"]);
    expect(amounts(349.85, "chf", "CHF", null)).toEqual(["CHF 349.85"]);
  });

  it("si en CHF la cantidad y el importe difieren, no oculta ninguno", () => {
    expect(amounts(300, "chf", "CHF", 349.85)).toEqual(["CHF 300.00", "CHF 349.85"]);
  });
});

describe("auditoría: no inventar ni ocultar cifras", () => {
  it("no redondea una cantidad con más de dos decimales hasta hacerla igual al importe", () => {
    expect(amounts(100.004, "chf", "CHF", 100)).toEqual(["CHF 100.004", "CHF 100.00"]);
    expect(formatChf(1000.1234)).toBe("CHF 1'000.1234");
  });

  it("una línea leída sin cantidad o importe numérico muestra un guion, nunca NaN ni CHF 0.00", () => {
    expect(lineAmounts(undefined, "hours", "h", "")).toEqual(["— h"]);
    expect(lineAmounts("abc", "chf", "CHF", undefined)).toEqual(["CHF —"]);
    expect(lineAmounts("120", "hours", "h", "4200")).toEqual(["120 h", "CHF 4'200.00"]);
    expect(lineAmounts(2, "days", "días", "sin dato")).toEqual(["2 días"]);
  });
});

const entry = (over: Partial<LedgerEntry>) =>
  ({ parent_entry_id: null, quantity: 1, unit: "hours", accrual_start: "2026-03-01", accrual_end: "2026-03-31", ...over }) as LedgerEntry;
const line = (e: LedgerEntry) => ({
  entry_type: e.entry_type,
  quantity: String(e.quantity),
  unit: e.unit,
  accrual_start: e.accrual_start,
  accrual_end: e.accrual_end,
  settlement_date: "2026-04-05",
});

describe("orden de los apuntes", () => {
  const normal = entry({ entry_type: "normalstunden", quantity: 120, accrual_end: "2026-03-20" });
  const sick = entry({ entry_type: "krankentaggeld", quantity: 40, accrual_start: "2026-03-21" });
  const accident = entry({ entry_type: "unfall_taggeld", quantity: 2, unit: "days" });
  const holiday = entry({ entry_type: "ferien", quantity: 349.85, unit: "chf" });

  it("sigue el orden de las líneas leídas en el documento", () => {
    const detected = [normal, sick, accident, holiday].map(line);
    expect(orderEntries([sick, holiday, normal, accident], detected)).toEqual([normal, sick, accident, holiday]);
  });

  it("sin lectura, ordena por devengo y concepto de forma estable", () => {
    expect(orderEntries([sick, holiday, accident, normal], [])).toEqual([normal, accident, holiday, sick]);
  });

  it("una rectificación negativa leída en el documento conserva su posición", () => {
    const storno = entry({ entry_type: "normalstunden", quantity: -8, accrual_start: "2026-03-30" });
    expect(orderEntries([normal, storno], [storno, normal].map(line))).toEqual([storno, normal]);
  });

  it("lo que no está en el documento va al final y no se modifica la lista recibida", () => {
    const list = [sick, normal];
    expect(orderEntries(list, [line(sick)])).toEqual([sick, normal]);
    expect(list).toEqual([sick, normal]);
  });
});
