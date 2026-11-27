/** T3.1 (EARS-LEG-002 / FLT-001): cruce automático contrato ↔ nómina, sin importar el orden de subida. */
import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { evaluateAlvEvidence, matchContracts } from "@/domain/rules/contract-gate";
import type { DocumentRecord, LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";

const template = demo.documents[1]!;
const doc = (id: string, doc_type: DocumentRecord["doc_type"], over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  ...template,
  id,
  doc_type,
  contract_type: doc_type === "rahmenvertrag" || doc_type === "einsatzvertrag" || doc_type === "unbefristet" ? doc_type : null,
  contract_document_id: null,
  target_company: null,
  verification_status: "document_backed",
  period_start: "2026-03-01",
  period_end: "2026-03-31",
  ...over,
});
const slip = doc("slip", "lohnabrechnung");
const entry: LedgerEntry = { ...demo.entries[0]!, id: "e1", document_id: "slip" };
const ids = (docs: DocumentRecord[], links: { document_id: string; contract_document_id: string }[] = []) =>
  matchContracts(slip, docs, links).map((d) => d.id);

describe("matchContracts", () => {
  it("encuentra contratos confirmados del mismo empleador, subidos antes o después", () => {
    const e = doc("e", "einsatzvertrag", { created_at: "2027-01-01T00:00:00Z" });
    expect(ids([slip, e])).toEqual(["e"]);
    expect(ids([e, slip])).toEqual(["e"]);
  });

  it("basta el solape de periodos; sin solape no cruza", () => {
    expect(ids([doc("p", "rahmenvertrag", { period_start: "2026-03-31", period_end: "2026-12-31" })])).toEqual(["p"]);
    expect(ids([doc("n", "rahmenvertrag", { period_start: "2026-04-01", period_end: "2026-12-31" })])).toEqual([]);
  });

  it.each(["pending", "rejected"] as const)("un contrato %s no cruza solo", (verification_status) => {
    expect(ids([doc("e", "einsatzvertrag", { verification_status })])).toEqual([]);
  });

  it("otro empleador no cruza; mayúsculas, espacios y Unicode no cuentan", () => {
    expect(ids([doc("x", "einsatzvertrag", { employer_name: "Otra AG" })])).toEqual([]);
    expect(ids([doc("y", "einsatzvertrag", { employer_name: "  temporär   ag BASEL ".normalize("NFD") })])).toEqual(["y"]);
  });

  it("orden determinista: misión, marco, indefinido, trabajo; luego inicio más reciente e id", () => {
    const docs = [
      doc("a", "arbeitsvertrag"),
      doc("r", "rahmenvertrag"),
      doc("e2", "einsatzvertrag", { period_start: "2026-01-01" }),
      doc("e1", "einsatzvertrag", { period_start: "2026-03-01" }),
      doc("u", "unbefristet"),
    ];
    expect(ids(docs)).toEqual(["e1", "e2", "r", "u", "a"]);
    expect(ids([...docs].reverse())).toEqual(["e1", "e2", "r", "u", "a"]);
  });

  it("un vínculo manual cuenta aunque no coincidan empleador ni periodo; rechazado o no contrato, no", () => {
    const m = doc("m", "einsatzvertrag", { employer_name: "Otra AG", period_start: "2025-01-01", period_end: "2025-01-31" });
    const link = (id: string) => ({ document_id: "slip", contract_document_id: id });
    expect(ids([m], [link("m")])).toEqual(["m"]);
    expect(ids([{ ...m, verification_status: "rejected" }], [link("m")])).toEqual([]);
    expect(ids([doc("l", "lohnabrechnung", { employer_name: "Otra AG" })], [link("l")])).toEqual([]);
  });
});

describe("historial con cruce automático", () => {
  const rows = (docs: DocumentRecord[], over: Partial<typeof EMPTY_FILTERS> = {}) =>
    filterHistory({ documents: docs, entries: [entry], permit: null }, { ...EMPTY_FILTERS, ...over });

  it("deriva contrato y modalidad sin vínculo previo, y filtra por cualquiera de los cruzados", () => {
    const docs = [slip, doc("r", "rahmenvertrag"), doc("e", "einsatzvertrag")];
    expect(rows(docs)[0]).toMatchObject({ contract_type: "einsatzvertrag", modality: "temporal" });
    expect(rows(docs, { contractType: "rahmenvertrag" })).toHaveLength(1);
    expect(rows(docs, { contractType: "unbefristet" })).toHaveLength(0);
  });

  it("un arbeitsvertrag (puede ser de plazo fijo) no se etiqueta como indefinido", () => {
    expect(rows([slip, doc("a", "arbeitsvertrag")])[0]).toMatchObject({ contract_type: null, modality: null });
  });
});

describe("EARS-LEG-002 — el cruce no relaja la prueba", () => {
  const evaluate = (docs: DocumentRecord[]) => evaluateAlvEvidence({ documents: docs, entries: [entry] });
  const full = (over: Partial<DocumentRecord> = {}) => [
    slip,
    doc("r", "rahmenvertrag", over),
    doc("e", "einsatzvertrag", over),
    doc("b", "arbeitgeberbescheinigung", over),
  ];

  it("variantes de escritura del empleador cubren la prueba", () => {
    expect(evaluate(full({ employer_name: "TEMPORÄR AG BASEL" })).missing_documents).toEqual([]);
  });

  it("solapar no basta: la prueba exige cubrir todo el devengo", () => {
    const partial = evaluate(full({ period_start: "2026-03-10" }));
    expect(partial.missing_documents).toEqual(["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung"]);
    expect(partial.conclusion.status).toBe("PENDIENTE_VERIFICACION");
  });
});
