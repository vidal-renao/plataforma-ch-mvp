import { describe, expect, it } from "vitest";
import { netQuantities } from "@/domain/ledger/net";
import { filterByAccrualPeriod } from "@/domain/ledger/period";
import { LedgerEntrySchema } from "@/domain/schemas";
import { ledgerRows } from "../fixtures/map";

const entries = ledgerRows.map((e) => LedgerEntrySchema.parse(e));
const march = { from: "2026-03-01", to: "2026-03-31" };

describe("EARS-FLT-002 — intersección por devengo, no por liquidación", () => {
  it("marzo incluye lo pagado en abril y mayo, identificando la fecha de pago", () => {
    const result = filterByAccrualPeriod(entries, march);
    expect(result.map((e) => [e.id, e.settlement_date, e.settled_outside_period])).toEqual([
      ["ent-001", "2026-04-05", true],
      ["ent-002", "2026-04-05", true],
      ["ent-003", "2026-05-05", true],
    ]);
  });

  it("abril no recoge horas devengadas en marzo", () => {
    expect(filterByAccrualPeriod(entries, { from: "2026-04-01", to: "2026-04-30" })).toEqual([]);
  });

  it("incluye los bordes del rango", () => {
    const ids = filterByAccrualPeriod(entries, { from: "2026-03-20", to: "2026-03-21" }).map((e) => e.id);
    expect(ids).toEqual(["ent-001", "ent-002"]);
  });

  it("no duplica en el trimestre ni con filas repetidas", () => {
    const quarter = filterByAccrualPeriod([...entries, ...entries], { from: "2026-01-01", to: "2026-03-31" });
    expect(quarter).toHaveLength(3);
    expect(netQuantities(quarter).normalstunden?.hours).toBe(112);
  });
});
