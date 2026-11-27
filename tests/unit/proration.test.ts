import { describe, expect, it } from "vitest";
import { buildGuidance } from "@/domain/guidance";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { netQuantities } from "@/domain/ledger/net";
import { filterByAccrualPeriod } from "@/domain/ledger/period";
import { assertIsoDate, assertPeriod, assertUuid } from "@/domain/query";
import { evaluatePermit } from "@/domain/rules/permits";
import { LedgerEntrySchema, type LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { ledgerRows } from "../fixtures/map";

const base = LedgerEntrySchema.parse(ledgerRows[0]);
const entry = (over: Partial<LedgerEntry>): LedgerEntry => ({
  ...base,
  accrual_start: "2026-03-30",
  accrual_end: "2026-04-01",
  quantity: 10,
  amount_chf: 100,
  ...over,
});
const march = { from: "2026-03-01", to: "2026-03-31" };
const april = { from: "2026-04-01", to: "2026-04-30" };

describe("EARS-FLT-002 — prorrateo opcional por días naturales", () => {
  it("por defecto el apunte cuenta entero", () => {
    expect(filterByAccrualPeriod([entry({})], march)[0]).toMatchObject({ quantity: 10, amount_chf: 100, prorated: false });
  });

  it("reparte por días y las partes suman exactamente el original", () => {
    const [a] = filterByAccrualPeriod([entry({})], march, { prorate: true });
    const [b] = filterByAccrualPeriod([entry({})], april, { prorate: true });
    expect(a).toMatchObject({ quantity: 6.6667, amount_chf: 66.67, prorated: true });
    expect(b).toMatchObject({ quantity: 3.3333, amount_chf: 33.33, prorated: true });
    expect(a!.quantity + b!.quantity).toBe(10);
    expect(a!.amount_chf! + b!.amount_chf!).toBe(100);
  });

  it("tres tramos contiguos, importes negativos y sin importe", () => {
    const long = entry({ accrual_start: "2026-02-28", accrual_end: "2026-04-01", quantity: -100, amount_chf: null });
    const parts = [{ from: "2026-02-01", to: "2026-02-28" }, march, april].map(
      (p) => filterByAccrualPeriod([long], p, { prorate: true })[0]!,
    );
    expect(Number(parts.reduce((s, p) => s + p.quantity, 0).toFixed(4))).toBe(-100);
    expect(parts.every((p) => p.amount_chf === null)).toBe(true);
  });

  it("un apunte contenido en el periodo no cambia", () => {
    const inside = entry({ accrual_end: "2026-03-31" });
    expect(filterByAccrualPeriod([inside], march, { prorate: true })[0]).toMatchObject({ quantity: 10, prorated: false });
  });

  it("el año bisiesto y el cambio de hora no alteran los días", () => {
    const leap = entry({ accrual_start: "2028-02-28", accrual_end: "2028-03-01", quantity: 3 });
    expect(filterByAccrualPeriod([leap], { from: "2028-02-29", to: "2028-02-29" }, { prorate: true })[0]!.quantity).toBe(1);
  });

  it("el filtro del historial lo ofrece como opción y los totales lo reflejan", () => {
    const filters = { ...EMPTY_FILTERS, from: "2026-03-01", to: "2026-03-10" };
    const whole = netQuantities(filterHistory(demo, filters)).normalstunden!.hours!;
    const part = netQuantities(filterHistory(demo, { ...filters, prorate: "1" })).normalstunden!.hours!;
    expect(whole).toBe(120);
    expect(part).toBe(60); // 10 de 20 días
  });
});

describe("EARS-FLT-002 — validación estricta de la consulta", () => {
  it.each(["2026-02-30", "01.03.2026", "2026-3-1", "", "2026-03-01T00:00:00Z"])("fecha inválida %j", (value) => {
    expect(() => assertIsoDate(value)).toThrow(/invalid date/);
    expect(() => filterByAccrualPeriod([], { from: value, to: "2026-12-31" })).toThrow(/invalid date/);
    expect(() => buildGuidance(demo, value)).toThrow(/invalid date/);
    expect(() => evaluatePermit(demo.permit, value)).toThrow(/invalid date/);
  });

  it("periodo invertido", () => {
    expect(() => assertPeriod({ from: "2026-04-01", to: "2026-03-01" })).toThrow(/invalid period/);
  });

  it("UUID estricto", () => {
    const id = "00000000-0000-4000-8000-00000000000a";
    expect(assertUuid(id)).toBe(id);
    for (const bad of ["doc-001", "", `${id} `, `${id};drop`, "00000000000040008000000000000000a"]) {
      expect(() => assertUuid(bad)).toThrow(/invalid id/);
    }
  });
});
