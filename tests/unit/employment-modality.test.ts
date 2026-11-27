import { describe, expect, it } from "vitest";
import { evaluateAlvEvidence } from "@/domain/rules/contract-gate";
import { DocumentSchema, LedgerEntrySchema, type DocumentRecord } from "@/domain/schemas";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { documentRows, ledgerRows } from "../fixtures/map";

const source: DocumentRecord = {
  ...DocumentSchema.parse(documentRows[1]),
  target_company: null,
  contract_type: null,
  verification_status: "officially_verified",
};
const entry = LedgerEntrySchema.parse({ ...ledgerRows[0], document_id: source.id });
const doc = (doc_type: DocumentRecord["doc_type"], over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  ...source,
  id: doc_type,
  doc_type,
  period_start: "2026-01-01",
  period_end: "2026-12-31",
  ...over,
});
const run = (...docs: DocumentRecord[]) => evaluateAlvEvidence({ documents: [source, ...docs], entries: [entry] });
const TEMP_ONLY = ["rahmenvertrag", "einsatzvertrag"];

describe("EARS-LEG-002 — empleo temporal frente a empleo directo", () => {
  it.each(["arbeitsvertrag", "unbefristet"] as const)("directo con %s y certificado: no exige Personalverleih", (type) => {
    const r = run(doc(type), doc("arbeitgeberbescheinigung"));
    expect(r.missing_documents).toEqual([]);
    expect(r.conclusion.status).toBe("ORIENTACION");
    expect(r.conclusion.assumptions).toContain("assumption.direct_employment");
    expect(r.conclusion.assumptions).not.toContain("assumption.temporary_work_personalverleih");
  });

  it("directo sin certificado del empleador: pendiente", () => {
    const r = run(doc("arbeitsvertrag"));
    expect(r.missing_documents).toEqual(["arbeitgeberbescheinigung"]);
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
  });

  it("sin contrato alguno no se asume empleo directo", () => {
    const r = run(doc("arbeitgeberbescheinigung"));
    expect(r.missing_documents).toEqual(TEMP_ONLY);
    expect(r.conclusion.assumptions).toContain("assumption.employment_type_unknown");
  });

  it("un contrato directo pendiente no es prueba de empleo directo", () => {
    const r = run(doc("arbeitsvertrag", { verification_status: "pending" }), doc("arbeitgeberbescheinigung"));
    expect(r.missing_documents).toEqual(TEMP_ONLY);
  });

  it("indicios mixtos: se exige todo", () => {
    const r = run(doc("arbeitsvertrag"), doc("rahmenvertrag"), doc("arbeitgeberbescheinigung"));
    expect(r.missing_documents).toEqual(["einsatzvertrag"]);
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
    expect(r.conclusion.assumptions).toEqual(
      expect.arrayContaining(["assumption.direct_employment", "assumption.temporary_work_personalverleih"]),
    );
  });

  it("una empresa de destino indica misión: el contrato directo no basta", () => {
    const r = evaluateAlvEvidence({
      documents: [{ ...source, target_company: "Pharma BS" }, doc("arbeitsvertrag"), doc("arbeitgeberbescheinigung")],
      entries: [entry],
    });
    expect(r.missing_documents).toEqual(TEMP_ONLY);
  });

  it("el contrato directo de otro empleador no cambia la modalidad", () => {
    const r = run(doc("arbeitsvertrag", { employer_name: "Otra AG" }), doc("arbeitgeberbescheinigung"));
    expect(r.missing_documents).toEqual(TEMP_ONLY);
  });

  it("el contrato directo debe cubrir el devengo", () => {
    const short = doc("arbeitsvertrag", { period_start: "2026-01-01", period_end: "2026-01-31" });
    expect(run(short, doc("arbeitgeberbescheinigung")).missing_documents).toEqual(["arbeitsvertrag"]);
  });

  it("textos en los tres idiomas", () => {
    for (const m of [de, en, es]) {
      expect(m.guidance.items).toHaveProperty("arbeitsvertrag");
      expect(m.guidance.items).toHaveProperty("proof_arbeitsvertrag");
      expect(m.guidance.assumptionText).toHaveProperty("assumption_direct_employment");
      expect(m.guidance.assumptionText).toHaveProperty("assumption_employment_type_unknown");
    }
  });
});
