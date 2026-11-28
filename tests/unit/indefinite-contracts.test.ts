/** T3.7 (EARS-DOC-001, LEG-002): contratos indefinidos y carta de despido / fin de misión. */
import { describe, expect, it } from "vitest";
import { buildGuidance } from "@/domain/guidance";
import { filterHistory, EMPTY_FILTERS } from "@/domain/ledger/filters";
import { effectiveEnd, evaluateAlvEvidence, isContract, matchContracts } from "@/domain/rules/contract-gate";
import { DocumentSchema, type DocumentRecord, type LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import { parseProposal } from "@/services/review/proposal";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const template = demo.documents[1]!;
const doc = (id: string, doc_type: DocumentRecord["doc_type"], over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  ...template,
  id,
  doc_type,
  contract_type: doc_type === "rahmenvertrag" || doc_type === "einsatzvertrag" || doc_type === "unbefristet" ? doc_type : null,
  contract_document_id: null,
  target_company: null,
  verification_status: "document_backed",
  period_start: "2026-01-01",
  period_end: "2026-12-31",
  ...over,
});
const open = (id: string, doc_type: DocumentRecord["doc_type"] = "einsatzvertrag", over: Partial<DocumentRecord> = {}) =>
  doc(id, doc_type, { open_ended: true, period_end: null, period_start: "2026-01-12", ...over });
const notice = (id: string, end: string, over: Partial<DocumentRecord> = {}) =>
  doc(id, "termination_notice", { period_start: end, period_end: end, ...over });
const slip = doc("slip", "lohnabrechnung", { period_start: "2026-03-01", period_end: "2026-03-31" });
const entry: LedgerEntry = { ...demo.entries[0]!, id: "e1", document_id: "slip", accrual_start: "2026-03-01", accrual_end: "2026-03-31" };
const proof = () => [slip, doc("r", "rahmenvertrag"), doc("b", "arbeitgeberbescheinigung")];
const evaluate = (docs: DocumentRecord[]) => evaluateAlvEvidence({ documents: docs, entries: [entry] });

describe("T3.7 — esquema y validación", () => {
  const base = { ...template, contract_document_id: null, doc_type: "einsatzvertrag" as const, contract_type: "einsatzvertrag" as const };

  it("sin `Periodo hasta` solo en un contrato indefinido", () => {
    expect(DocumentSchema.safeParse({ ...base, open_ended: true, period_end: null }).success).toBe(true);
    expect(DocumentSchema.safeParse({ ...base, period_end: null }).success).toBe(false);
    expect(DocumentSchema.safeParse({ ...base, doc_type: "lohnabrechnung", contract_type: null, open_ended: true, period_end: null }).success).toBe(false);
    expect(DocumentSchema.safeParse({ ...base, doc_type: "termination_notice", contract_type: null }).success).toBe(true);
  });

  const form = { doc_type: "arbeitsvertrag", employer_name: "A AG", canton: "BS", period_start: "2026-01-01", period_end: "" };

  it("subida: la casilla `unbefristet` hace opcional el final", () => {
    expect(DocumentMetadataSchema.parse({ ...form, open_ended: "on" })).toMatchObject({ open_ended: true, period_end: null });
    expect(DocumentMetadataSchema.safeParse(form).success).toBe(false);
    expect(DocumentMetadataSchema.safeParse({ ...form, doc_type: "lohnabrechnung", open_ended: "on" }).success).toBe(false);
    expect(DocumentMetadataSchema.parse({ ...form, period_end: "2026-02-01" })).toMatchObject({ open_ended: false, period_end: "2026-02-01" });
  });

  it("revisión: un contrato indefinido pendiente se puede guardar sin final", () => {
    const input = { employer_name: "A AG", target_company: "", period_start: "2026-01-01", period_end: "" };
    expect(parseProposal(input)).toBeNull();
    expect(parseProposal(input, { openEnded: true })?.metadata).toMatchObject({ period_end: null });
  });
});

describe("T3.7 — cobertura de un contrato indefinido", () => {
  it("cruza y prueba las nóminas posteriores a `Periodo desde`", () => {
    const docs = [...proof(), open("c")];
    expect(matchContracts(slip, docs).map((d) => d.id)).toContain("c");
    expect(evaluate(docs).missing_documents).toEqual([]);
    expect(filterHistory({ documents: docs, entries: [entry], permit: null }, EMPTY_FILTERS)[0]!.contract_types).toContain("einsatzvertrag");
    expect(buildGuidance({ documents: [open("c", "einsatzvertrag", { verification_status: "officially_verified" })], entries: [], permit: null }, "2026-03-31").verified_facts[0]).toMatchObject({ period_end: null });
  });

  it("no cubre lo anterior al inicio", () => {
    expect(evaluate([...proof(), open("c", "einsatzvertrag", { period_start: "2026-03-10" })]).missing_documents).toEqual(["einsatzvertrag"]);
  });
});

describe("T3.7 — la Kündigung cierra el contrato vinculado", () => {
  const link = (a: string, b: string) => ({ document_id: a, contract_document_id: b });

  it("es un documento propio: ni contrato ni certificado del empleador", () => {
    expect(isContract(notice("n", "2026-02-28"))).toBe(false);
    const docs = [slip, doc("r", "rahmenvertrag"), open("c"), notice("n", "2026-12-31")];
    expect(evaluate(docs).missing_documents).toEqual(["arbeitgeberbescheinigung"]);
  });

  it("con vínculo expreso, la fecha efectiva cierra ese contrato", () => {
    const c = open("c");
    const n = notice("n", "2026-03-13", { contract_document_id: "c" });
    expect(effectiveEnd(c, [c, n])).toBe("2026-03-13");
    expect(effectiveEnd(c, [c, notice("m", "2026-03-13")], [link("m", "c")])).toBe("2026-03-13");
    // la carta también acorta el Rahmenvertrag del mismo empleador
    expect(evaluate([...proof(), c, n]).missing_documents).toEqual(["rahmenvertrag", "einsatzvertrag"]);
    expect(evaluate([...proof(), c, notice("n", "2026-03-31", { contract_document_id: "c" })]).missing_documents).toEqual([]);
    expect(matchContracts({ ...slip, period_start: "2026-04-01", period_end: "2026-04-30" }, [c, n])).toEqual([]);
  });

  it("sin vínculo cierra todos los del empleador ya empezados; nunca los de otro", () => {
    const [a, b] = [open("a"), open("b", "rahmenvertrag")];
    const n = notice("n", "2026-03-13");
    expect(effectiveEnd(a, [a, n])).toBe("2026-03-13");
    expect(effectiveEnd(a, [a, b, n])).toBe("2026-03-13");
    expect(effectiveEnd(b, [a, b, n])).toBe("2026-03-13");
    expect(effectiveEnd(a, [a, { ...n, employer_name: "Otra AG" }])).toBeNull();
  });

  it("una carta sin confirmar no cierra nada, y un contrato con final no se alarga", () => {
    const c = open("c");
    expect(effectiveEnd(c, [c, notice("n", "2026-03-13", { verification_status: "pending", contract_document_id: "c" })])).toBeNull();
    const fixed = doc("f", "einsatzvertrag");
    expect(effectiveEnd(fixed, [fixed, notice("n", "2027-03-13", { contract_document_id: "f" })])).toBe("2026-12-31");
  });
});

describe("T3.7/T3.9 — misión no es empleo directo", () => {
  it("el contrato de trabajo de la misma misión no marca modalidad mixta", () => {
    const docs = [...proof(), open("c"), open("u", "unbefristet")];
    const r = evaluate(docs);
    expect(r.missing_documents).toEqual([]);
    expect(r.conclusion.assumptions).toContain("assumption.temporary_work_personalverleih");
    expect(r.conclusion.assumptions).not.toContain("assumption.direct_employment");
  });

  it("un contrato directo posterior a la misión sí es modalidad mixta", () => {
    const docs = [...proof(), doc("c", "einsatzvertrag", { period_end: "2026-03-31" }), doc("a", "arbeitsvertrag", { period_start: "2026-05-01" })];
    expect(evaluate(docs).conclusion.assumptions).toContain("assumption.direct_employment");
  });
});

describe("T3.7 — textos", () => {
  it("DE/EN/ES", () => {
    for (const m of [de, en, es]) {
      expect(m.guidance.items).toHaveProperty("termination_notice");
      expect(m.documents).toHaveProperty("open_ended");
    }
    expect(es.guidance.items).toHaveProperty("termination_notice", "Carta de despido / Fin de misión (Kündigung)");
  });
});
