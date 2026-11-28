/** Auditoría de la Fase 3.1 (EARS-LEG-002, SEC-001/002): reproducción de los hallazgos altos y medios. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildDossierModel } from "@/domain/export/model";
import { effectiveEnd, evaluateAlvEvidence, matchContracts, type DocumentLink } from "@/domain/rules/contract-gate";
import type { DocumentRecord, LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { renderDossierPdf, toRenderable } from "@/services/export/pdf";
import de from "../../messages/de.json";

const doc = (id: string, doc_type: DocumentRecord["doc_type"], over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  ...demo.documents[1]!,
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
  doc(id, doc_type, { open_ended: true, period_end: null, ...over });
const notice = (over: Partial<DocumentRecord> = {}) =>
  doc("n", "termination_notice", { period_start: "2026-03-10", period_end: "2026-03-15", ...over });
const slip = doc("slip", "lohnabrechnung", { period_start: "2026-05-01", period_end: "2026-05-31" });
const may: LedgerEntry = { ...demo.entries[0]!, id: "may", document_id: "slip", accrual_start: "2026-05-01", accrual_end: "2026-05-31" };
const certificate = doc("b", "arbeitgeberbescheinigung");
const missing = (docs: DocumentRecord[], links: DocumentLink[] = [], source: DocumentRecord = slip) =>
  evaluateAlvEvidence({ documents: [source, certificate, ...docs], entries: [may], links }).missing_documents;
const link = (id: string): DocumentLink => ({ document_id: "n", contract_document_id: id });

describe("A1 — la Kündigung, los vínculos y la ambigüedad solo pueden acortar la vigencia", () => {
  const mission = open("e");

  it("S1: con un Rahmenvertrag indefinido además, cierra los dos", () => {
    const docs = [mission, open("r", "rahmenvertrag"), notice()];
    expect(effectiveEnd(mission, docs)).toBe("2026-03-15");
    expect(missing(docs)).toEqual(["rahmenvertrag", "einsatzvertrag"]);
  });

  it("S2: un contrato registrado después pero anterior al cierre no reabre nada", () => {
    const late = open("late", "einsatzvertrag", { period_start: "2026-02-01" });
    const docs = [mission, late, notice()];
    expect(effectiveEnd(late, docs)).toBe("2026-03-15");
    expect(effectiveEnd(mission, docs)! <= "2026-03-15").toBe(true);
  });

  it("S3: vincular la carta a otro tipo de contrato no reabre la misión", () => {
    const fixed = doc("fr", "rahmenvertrag", { period_end: "2026-02-28" });
    expect(effectiveEnd(mission, [mission, fixed, notice()], [link("fr")])).toBe("2026-03-15");
    const frame = open("or", "rahmenvertrag");
    expect(effectiveEnd(mission, [mission, frame, notice()], [link("or")])).toBe("2026-03-15");
  });

  it("S3b: un `contract_document_id` que apunta a una nómina se ignora", () => {
    expect(effectiveEnd(mission, [mission, slip, notice({ contract_document_id: "slip" })])).toBe("2026-03-15");
  });

  it("entre dos misiones abiertas, el vínculo dice cuál; la de otro empleador no se toca", () => {
    const first = open("a", "einsatzvertrag");
    const other = open("x", "einsatzvertrag", { employer_name: "Otra AG" });
    const docs = [first, other, notice()];
    expect(effectiveEnd(other, docs, [link("x")])).toBeNull();
    expect(effectiveEnd(first, docs, [link("x")])).toBe("2026-03-15");
  });

  it("B1: también acorta un contrato de plazo fijo", () => {
    const fixed = doc("f", "einsatzvertrag");
    expect(effectiveEnd(fixed, [fixed, notice()])).toBe("2026-03-15");
  });
});

describe("M3 — un indefinido no cubre misiones posteriores", () => {
  const first = open("a", "einsatzvertrag", { target_company: "Cliente X AG" });
  const frame = open("r", "rahmenvertrag");

  it("termina el día anterior a la siguiente misión del mismo empleador, aunque esta ya haya acabado", () => {
    const next = doc("b2", "einsatzvertrag", { period_start: "2026-04-01", period_end: "2026-04-15" });
    expect(effectiveEnd(first, [first, next])).toBe("2026-03-31");
    expect(missing([first, frame, next])).toEqual(["einsatzvertrag"]);
    expect(effectiveEnd(frame, [frame, next])).toBeNull();
  });

  it("no cubre una nómina de otra empresa de destino", () => {
    const other = { ...slip, target_company: "Cliente Z AG" };
    expect(missing([first, frame], [], other)).toEqual(["einsatzvertrag"]);
    expect(matchContracts(other, [other, first]).map((d) => d.id)).toEqual([]);
    expect(missing([first, frame], [], { ...slip, target_company: "CLIENTE X AG" })).toEqual([]);
  });
});

describe("A2 / B9 — el PDF no se bloquea ni admite caracteres invisibles", () => {
  it("nombres y direcciones enormes sin espacios se generan en poco tiempo", { timeout: 60_000 }, async () => {
    const huge = "x".repeat(5_000);
    const documents = demo.documents.map((d) => ({ ...d, employer_name: `${d.employer_name}${huge}`, employer_address: huge }));
    const permit = { ...demo.permit, applicant_name: huge, address_line: huge, city: huge };
    const model = buildDossierModel({ accepted: true, data: { ...demo, documents, permit }, onDate: "2026-03-31" });
    const started = performance.now();
    await renderDossierPdf(model, de);
    expect(performance.now() - started).toBeLessThan(15_000);
  });

  it("elimina controles bidi y de anchura cero", () => {
    expect(toRenderable("A​G‮ Basel⁦﻿", () => true)).toBe("AG Basel");
  });
});

describe("M2 — fixtures claramente ficticias", () => {
  const fixtures = readFileSync("tests/fixtures/swiss-gav.ts", "utf8");

  it("solo usa el código postal ficticio 9999 y razones sociales Muster/Beispiel", () => {
    const postcodes = [...fixtures.matchAll(/(?:CH-)?\b(\d{4}) [A-ZÄÖÜ][a-zäöü]+/g)].map((m) => m[1]);
    expect(postcodes.length).toBeGreaterThan(0);
    expect([...new Set(postcodes)]).toEqual(["9999"]);
    const companies = [...fixtures.matchAll(/([^"`,[\]|]+?)\s(?:AG|GmbH)\b/g)].map((m) => m[1]!.trim());
    expect(companies.filter((name) => !/Muster|Beispiel/.test(name))).toEqual([]);
  });

  it("sin horas de inicio", () => {
    expect(fixtures).not.toMatch(/\b\d{1,2}:\d{2}\b/);
  });
});
