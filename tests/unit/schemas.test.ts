import { describe, expect, it } from "vitest";
import {
  DocumentSchema,
  LedgerEntrySchema,
  PermitProfileSchema,
  RuleConclusionSchema,
} from "@/domain/schemas";
import { documentRows, ledgerRows, rav, USER_A } from "../fixtures/map";

describe("EARS-DOC-001 — metadatos y enlace al original", () => {
  it("acepta los documentos y apuntes del fixture", () => {
    for (const d of documentRows) expect(DocumentSchema.parse(d).id).toBe((d as { id?: string }).id);
    for (const e of ledgerRows) LedgerEntrySchema.parse(e);
    PermitProfileSchema.parse({ id: "permit-001", user_id: USER_A, ...rav.user_profile });
  });

  it.each([
    "source_type",
    "storage_path",
    "employer_name",
    "target_company",
    "contract_type",
    "period_start",
    "period_end",
    "verification_status",
  ])("rechaza un documento sin %s", (field) => {
    const doc: Record<string, unknown> = { ...documentRows[1] };
    delete doc[field];
    expect(DocumentSchema.safeParse(doc).success).toBe(false);
  });

  it("es estricto: campos desconocidos, fechas imposibles y periodos invertidos", () => {
    const base = documentRows[1];
    expect(DocumentSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(DocumentSchema.safeParse({ ...base, period_start: "2026-02-30" }).success).toBe(false);
    expect(DocumentSchema.safeParse({ ...base, period_end: "2026-02-01" }).success).toBe(false);
    expect(LedgerEntrySchema.safeParse({ ...ledgerRows[0], accrual_end: "2026-02-01" }).success).toBe(false);
  });
});

describe("EARS-LEG-005 — trazabilidad de conclusiones", () => {
  const conclusion = {
    rule_id: "r",
    status: "ORIENTACION",
    message_key: "m",
    source_url: "https://www.fedlex.admin.ch/",
    effective_date: "2026-01-01",
    last_consulted: "2026-11-27",
    assumptions: ["a"],
    evidence_status: "DOCUMENTADO",
    legal_review_pending: true,
  };

  it("acepta una conclusión completa", () => {
    RuleConclusionSchema.parse(conclusion);
  });

  it.each(["source_url", "effective_date", "last_consulted", "assumptions", "evidence_status"])(
    "exige %s no vacío",
    (field) => {
      const empty = field === "assumptions" ? [] : "";
      expect(RuleConclusionSchema.safeParse({ ...conclusion, [field]: empty }).success).toBe(false);
    },
  );

  it("no admite un estado que afirme un derecho", () => {
    expect(RuleConclusionSchema.safeParse({ ...conclusion, status: "DERECHO_CONFIRMADO" }).success).toBe(false);
  });
});
