import { describe, expect, it } from "vitest";
import { evaluateAlvEvidence } from "@/domain/rules/contract-gate";
import { RuleConclusionSchema, type DocumentRecord, type LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const generic = ["assumption.temporary_work_personalverleih", "assumption.direct_employment", "assumption.employment_type_unknown"];

describe("EARS-LEG-002/005 — modalidad por empleador", () => {
  it("con dos empleadores indica cuál es cuál y no mezcla supuestos genéricos", () => {
    const { conclusion } = evaluateAlvEvidence(demo);
    expect(conclusion.employer_modalities).toEqual([
      { employer_name: "Direkt Handels GmbH", modality: "direct" },
      { employer_name: "Temporär AG Basel", modality: "temporary" },
    ]);
    expect(conclusion.assumptions.filter((a) => generic.includes(a))).toEqual([]);
    RuleConclusionSchema.parse(conclusion);
  });

  it("incluye el empleador de modalidad sin acreditar", () => {
    const other: DocumentRecord = { ...demo.documents[1]!, id: "x", employer_name: "Ohne Vertrag AG", target_company: null, contract_document_id: null };
    const entry: LedgerEntry = { ...demo.entries[0]!, id: "ex", document_id: "x" };
    const { conclusion } = evaluateAlvEvidence({ documents: [...demo.documents, other], entries: [...demo.entries, entry] });
    expect(conclusion.employer_modalities).toContainEqual({ employer_name: "Ohne Vertrag AG", modality: "unknown" });
  });

  it("con un solo empleador se mantiene el supuesto y no hay desglose", () => {
    const entries = demo.entries.filter((e) => e.document_id === "doc-002");
    const { conclusion } = evaluateAlvEvidence({ documents: demo.documents, entries });
    expect(conclusion.employer_modalities).toBeUndefined();
    expect(conclusion.assumptions).toContain("assumption.temporary_work_personalverleih");
  });

  it("textos en los tres idiomas", () => {
    for (const m of [de, en, es]) {
      expect(Object.keys(m.guidance.modality).sort()).toEqual(["direct", "mixed", "temporary", "unknown"]);
      expect(m.guidance.modalityTitle).toBeTruthy();
    }
  });
});
