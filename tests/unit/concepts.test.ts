import { describe, expect, it } from "vitest";
import { aggregateConcepts } from "@/domain/rules/concepts";
import { LedgerEntrySchema, type LedgerEntry } from "@/domain/schemas";
import { ledgerRows, rav } from "../fixtures/map";

const entries = ledgerRows.map((e) => LedgerEntrySchema.parse(e));
const base = entries[0] as LedgerEntry;
const make = (id: string, entry_type: LedgerEntry["entry_type"], quantity: number): LedgerEntry => ({
  ...base,
  id,
  entry_type,
  quantity,
});

describe("EARS-LEG-001 — horas trabajadas y subsidios separados", () => {
  it("100h Normalstunden + 40h KTG nunca son 140h trabajadas", () => {
    const r = aggregateConcepts([make("1", "normalstunden", 100), make("2", "krankentaggeld", 40)]);
    expect(r.worked_hours).toBe(100);
    expect(r.krankentaggeld.hours).toBe(40);
    expect(r.unfall_taggeld.hours).toBe(0);
    expect(JSON.stringify(r)).not.toContain("140");
  });

  it("separa accidente y no convierte días ni importes en horas", () => {
    const r = aggregateConcepts([
      make("1", "unfall_taggeld", 16),
      { ...make("2", "krankentaggeld", 5), unit: "days" },
      { ...make("3", "lohn_basis", 4200), unit: "chf" },
    ]);
    expect(r.worked_hours).toBe(0);
    expect(r.unfall_taggeld.hours).toBe(16);
    expect(r.krankentaggeld).toEqual({ hours: 0, days: 5, chf: 0 });
  });

  it("fixture de marzo", () => {
    const r = aggregateConcepts(entries);
    expect(r.worked_hours).toBe(rav.expected_assertions.march_net_normalstunden);
    expect(r.krankentaggeld.hours).toBe(rav.expected_assertions.march_krankentaggeld_hours);
  });
});
