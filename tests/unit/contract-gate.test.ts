import { describe, expect, it } from "vitest";
import { evaluateAlvEvidence } from "@/domain/rules/contract-gate";
import { DocumentSchema, LedgerEntrySchema, RuleConclusionSchema, type DocumentRecord } from "@/domain/schemas";
import { documentRows, ledgerRows, rav } from "../fixtures/map";

const documents = documentRows.map((d) => DocumentSchema.parse(d));
const entries = ledgerRows.map((e) => LedgerEntrySchema.parse(e));
const base = documents[1] as DocumentRecord;
const extra = (id: string, doc_type: DocumentRecord["doc_type"], over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  ...base,
  id,
  doc_type,
  ...over,
});
const complete = [...documents, extra("e", "einsatzvertrag"), extra("a", "arbeitgeberbescheinigung")];

describe("EARS-LEG-002 — bloqueo sin prueba contractual", () => {
  it("nóminas sin Einsatzvertrag: PENDIENTE_VERIFICACION y documentos faltantes", () => {
    const r = evaluateAlvEvidence({ documents, entries });
    expect(r.conclusion.status).toBe(rav.expected_assertions.expected_alv_status);
    expect(r.missing_documents).toEqual(rav.expected_assertions.missing_critical_docs);
    RuleConclusionSchema.parse(r.conclusion);
  });

  it("un documento sin verificar no cuenta como prueba", () => {
    const docs = complete.map((d) => (d.id === "e" ? { ...d, verification_status: "pending" as const, content_sha256: null } : d));
    expect(evaluateAlvEvidence({ documents: docs, entries }).missing_documents).toContain("einsatzvertrag");
  });

  it.each([{ employer_name: "Otra AG" }, { period_start: "2024-01-01", period_end: "2024-01-31" }])(
    "la prueba de otro empleador o periodo no cubre: %o",
    (over) => {
      const docs = [...documents, extra("e", "einsatzvertrag", over), extra("a", "arbeitgeberbescheinigung")];
      expect(evaluateAlvEvidence({ documents: docs, entries }).missing_documents).toContain("einsatzvertrag");
    },
  );

  it("un contrato que cubre solo parte del periodo no basta", () => {
    const docs = [
      ...documents,
      extra("e", "einsatzvertrag", { period_start: "2026-03-01", period_end: "2026-03-05" }),
      extra("a", "arbeitgeberbescheinigung"),
    ];
    expect(evaluateAlvEvidence({ documents: docs, entries }).missing_documents).toEqual(["einsatzvertrag"]);
  });

  it("sin datos, todo queda pendiente", () => {
    const r = evaluateAlvEvidence({ documents: [], entries: [] });
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
    expect(r.missing_documents).toEqual(["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung"]);
  });

  it("con documentación completa solo orienta, nunca adjudica derecho", () => {
    const r = evaluateAlvEvidence({ documents: complete, entries });
    expect(r.missing_documents).toEqual([]);
    expect(r.conclusion.status).toBe("ORIENTACION");
    expect(r.conclusion.message_key).toBe("alv.evidence_complete_authority_decides");
  });
});
