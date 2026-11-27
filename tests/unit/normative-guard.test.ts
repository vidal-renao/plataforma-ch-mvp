import { describe, expect, it } from "vitest";
import { evaluateAlvEvidence } from "@/domain/rules/contract-gate";
import { evaluatePermit } from "@/domain/rules/permits";
import { findRuleVersion } from "@/domain/rules/registry";
import { DocumentSchema, LedgerEntrySchema, PermitProfileSchema, RuleConclusionSchema } from "@/domain/schemas";
import { documentRows, ledgerRows, rav, USER_A } from "../fixtures/map";

const documents = documentRows.map((d) => DocumentSchema.parse(d));
const entries = ledgerRows.map((e) => LedgerEntrySchema.parse(e));
const profile = PermitProfileSchema.parse({ id: "p1", user_id: USER_A, ...rav.user_profile });

describe("EARS-LEG-004 — inhibición sin normativa vigente", () => {
  it.each(["2025-12-31", "2027-01-01"])("permiso en %s: indeterminado, sin hallazgos", (date) => {
    const r = evaluatePermit(profile, date);
    expect(r.conclusion.status).toBe("INDETERMINADO");
    expect(r.conclusion.message_key).toBe("norm.no_coverage");
    expect(r.findings).toEqual([]);
    RuleConclusionSchema.parse(r.conclusion);
  });

  it("ALV: basta un apunte fuera de cobertura para inhibir", () => {
    const old = { ...entries[0]!, id: "old", accrual_start: "2025-11-01", accrual_end: "2025-11-30" };
    const r = evaluateAlvEvidence({ documents, entries: [...entries, old] });
    expect(r.conclusion.status).toBe("INDETERMINADO");
    expect(r.conclusion.message_key).toBe("norm.no_coverage");
  });

  it("ALV: un periodo que cruza el fin de cobertura queda indeterminado", () => {
    const cross = { ...entries[0]!, accrual_start: "2026-12-15", accrual_end: "2027-01-15" };
    expect(evaluateAlvEvidence({ documents, entries: [cross] }).conclusion.status).toBe("INDETERMINADO");
  });

  it("regla desconocida no tiene versión", () => {
    expect(findRuleVersion("x", "2026-03-01")).toBeUndefined();
  });
});

describe("EARS-LEG-005 — toda conclusión lleva fuente, vigencia, consulta, supuestos y evidencia", () => {
  it("se cumple en las conclusiones del motor", () => {
    const conclusions = [
      evaluatePermit(profile, "2026-03-01").conclusion,
      evaluateAlvEvidence({ documents, entries }).conclusion,
    ];
    for (const c of conclusions) {
      RuleConclusionSchema.parse(c);
      // alv.evidence tiene fuentes revisadas; permit.eu_efta (FZA) sigue pendiente.
      expect(c.legal_review_pending).toBe(c.rule_id === "permit.eu_efta");
    }
  });
});
