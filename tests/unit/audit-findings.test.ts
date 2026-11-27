import { describe, expect, it } from "vitest";
import { appendEntry } from "@/domain/ledger/net";
import { aggregateConcepts } from "@/domain/rules/concepts";
import { evaluatePermit } from "@/domain/rules/permits";
import { conclude } from "@/domain/rules/registry";
import { LedgerEntrySchema, PermitProfileSchema, type LedgerEntry } from "@/domain/schemas";
import { ledgerRows, rav, USER_A } from "../fixtures/map";

const [original, , storno] = ledgerRows.map((e) => LedgerEntrySchema.parse(e)) as [LedgerEntry, LedgerEntry, LedgerEntry];

describe("hallazgos de auditoría", () => {
  it("EARS-FLT-003: una corrección enlaza al original y dentro de su devengo", () => {
    const ledger = [original, storno];
    expect(() => appendEntry(ledger, { ...storno, id: "x", parent_entry_id: storno.id })).toThrow(/original/);
    expect(() => appendEntry(ledger, { ...storno, id: "y", accrual_start: "2026-07-01", accrual_end: "2026-07-01" })).toThrow(/accrual/);
    expect(LedgerEntrySchema.safeParse({ ...original, quantity: -1 }).success).toBe(false);
  });

  it("EARS-LEG-001: ninguna unidad admitida desaparece de las métricas", () => {
    expect(LedgerEntrySchema.safeParse({ ...original, unit: "chf" }).success).toBe(false);
    const r = aggregateConcepts([{ ...original, entry_type: "krankentaggeld", unit: "chf", quantity: 500 }]);
    expect(r.krankentaggeld).toEqual({ hours: 0, days: 0, chf: 500 });
    expect(r.worked_hours).toBe(0);
  });

  it("EARS-LEG-004: sin fecha de evento no hay conclusión orientativa", () => {
    const r = conclude("alv.evidence", [], {
      status: "ORIENTACION", message_key: "m", evidence_status: "DOCUMENTADO", assumptions: ["a"],
    });
    expect(r.conclusion.status).toBe("INDETERMINADO");
  });

  it("EARS-LEG-004: fuera de cobertura se conservan los avisos de hecho, sin conclusión", () => {
    const profile = PermitProfileSchema.parse({ id: "p", user_id: USER_A, ...rav.user_profile, valid_until: "2026-01-31" });
    const r = evaluatePermit(profile, "2027-02-01");
    expect(r.conclusion.status).toBe("INDETERMINADO");
    expect(r.findings).toContain("permit.expired");
  });
});
