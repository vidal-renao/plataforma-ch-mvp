/** T3.8 (EARS-DOC-002, LEG-001): nóminas de trabajo temporal, contratos y Kündigung. */
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { aggregateConcepts } from "@/domain/rules/concepts";
import type { DocumentRecord, LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { localExtractor } from "@/services/extraction/local-parser";
import { ExtractionResultSchema, type ExtractionResult } from "@/services/extraction/types";
import { proposalsFrom } from "@/services/ingestion/auto-propose";
import { inheritFromContracts } from "@/services/ingestion/inherit";
import { swissPdf, type Row } from "../fixtures/swiss-pdf";
import {
  WEEKLY_CONTRACT,
  WEEKLY_PAYOUT,
  WEEKLY_PAYSLIP,
  KUENDIGUNG,
  TABLE_CONTRACT,
  TABLE_PAYSLIP,
} from "../fixtures/swiss-gav";

const parse = async (rows: Row[]) => {
  const result = await localExtractor.extract({ bytes: await swissPdf(rows, { size: 8, step: 20 }), mime: "application/pdf", docType: "otro" });
  return ExtractionResultSchema.parse(result);
};
const header = (r: ExtractionResult) => Object.fromEntries(r.fields.map((f) => [f.field_name, f.value]));
const SHORT = ["entry_type", "quantity", "unit", "amount_chf"] as const;
const lines = (r: ExtractionResult) => proposalsFrom(r).map((p) => SHORT.map((k) => p[k]));

describe("Tabla Basis | Ansatz | Betrag | Summe", () => {
  it("empleador y dirección desde el pie, fecha de emisión como liquidación", async () => {
    const r = await parse(TABLE_PAYSLIP);
    expect(r.doc_type).toBe("lohnabrechnung");
    expect(header(r)).toMatchObject({
      employer_name: "Beispiel Stellenbüro GmbH",
      employer_address: "Beispielweg 1, CH-9999 Musterdorf",
      period_start: "2024-02-01",
      period_end: "2024-02-29",
      settlement_date: "2024-03-08",
    });
  });

  it("clasifica cada concepto; lo retenido entre paréntesis no es un pago y las dietas no son apuntes", async () => {
    expect(lines(await parse(TABLE_PAYSLIP))).toEqual([
      ["normalstunden", 50, "hours", 1000],
      ["ferien_rueckbehalt", 75, "chf", 75],
      ["feiertag", 25, "chf", 25],
      ["dreizehnter", 75, "chf", 75],
      ["ferien", 250, "chf", 250],
    ]);
  });
});

describe("Tabla Anzahl/Basis | Betrag | Total, varias semanas", () => {
  it("devengo por semana, retención de vacaciones, suplemento cotizable y subsidio con su rango", async () => {
    const r = await parse(WEEKLY_PAYSLIP);
    expect(header(r)).toMatchObject({ employer_name: "Muster Temporär AG", employer_address: "Mustergasse 2, 9999 Musterdorf", settlement_date: "2025-10-07" });
    expect(lines(r)).toEqual([
      ["normalstunden", 8, "hours", 240],
      ["dreizehnter", 20, "chf", 20],
      ["feiertag", 8, "chf", 8],
      ["ferien_rueckbehalt", 24, "chf", 24],
      ["zulage", 12, "chf", 12],
      ["normalstunden", 40, "hours", 1200],
      ["ferien_rueckbehalt", 120, "chf", 120],
      ["krankentaggeld", 4, "days", 480],
    ]);
    const proposals = proposalsFrom(r);
    expect(proposals[0]).toMatchObject({ accrual_start: "2025-09-08", accrual_end: "2025-09-14" });
    expect(proposals[5]).toMatchObject({ accrual_start: "2025-09-22", accrual_end: "2025-09-28" });
    expect(proposals[7]).toMatchObject({ accrual_start: "2025-09-09", accrual_end: "2025-09-14" });
  });

  it("EARS-LEG-001: solo las horas normales suman como trabajadas (coincide con el total impreso)", async () => {
    const entries = proposalsFrom(await parse(WEEKLY_PAYSLIP)).map(
      (p, i): LedgerEntry => ({ ...demo.entries[0]!, ...p, id: `p${i}`, parent_entry_id: null }),
    );
    expect(aggregateConcepts(entries).worked_hours).toBe(48);
  });

  it("el pago efectivo del saldo de vacaciones es `ferien`", async () => {
    const r = await parse(WEEKLY_PAYOUT);
    expect(lines(r)).toEqual([
      ["ferien", 10, "days", 1500],
      ["unfall_taggeld", 19, "days", 2850],
    ]);
    expect(proposalsFrom(r)[1]).toMatchObject({ accrual_start: "2026-04-07", accrual_end: "2026-04-25", settlement_date: "2026-05-12" });
  });
});

describe("contratos y Kündigung", () => {
  it("indefinido, empresa de destino, referencia y dirección; la Kündigungsfrist no lo convierte en despido", async () => {
    const r = await parse(WEEKLY_CONTRACT);
    expect(r).toMatchObject({ doc_type: "einsatzvertrag", open_ended: true, lines: [] });
    expect(header(r)).toEqual({
      employer_name: "Muster Temporär AG",
      employer_address: "Mustergasse 2, 9999 Musterdorf",
      target_company: "Muster Bau AG",
      mission_reference: "900001",
      period_start: "2026-08-11",
    });
  });

  it("un `Arbeitsvertrag` con Einsatzbetrieb es un contrato de misión", async () => {
    const r = await parse(TABLE_CONTRACT);
    expect(r).toMatchObject({ doc_type: "einsatzvertrag", open_ended: true, lines: [] });
    expect(header(r)).toEqual({
      employer_name: "Beispiel Stellenbüro GmbH",
      employer_address: "Beispielweg 1, 9999 Musterdorf",
      target_company: "Beispiel Elektro AG",
      mission_reference: "900002",
      period_start: "2024-08-12",
    });
  });

  it("Kündigung: fecha de emisión y fecha efectiva", async () => {
    const r = await parse(KUENDIGUNG);
    expect(r.doc_type).toBe("termination_notice");
    expect(header(r)).toMatchObject({
      employer_name: "Beispiel Stellenbüro GmbH",
      period_start: "2025-02-10",
      period_end: "2025-02-14",
    });
    expect(r.lines).toEqual([]);
  });

  it("un PDF sin capa de texto se avisa como escaneado", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const r = await localExtractor.extract({ bytes: await pdf.save(), mime: "application/pdf", docType: "otro" });
    expect(ExtractionResultSchema.parse(r)).toEqual({ fields: [], lines: [], warning: "no_text_layer" });
  });
});

describe("herencia de empresa de destino y referencia", () => {
  const contract: DocumentRecord = {
    ...demo.documents[0]!,
    id: "c",
    doc_type: "einsatzvertrag",
    employer_name: "Muster Temporär AG",
    target_company: "Muster Bau AG",
    mission_reference: "900001",
    period_start: "2026-01-01",
    period_end: null,
    open_ended: true,
    verification_status: "document_backed",
  };
  const upload = {
    doc_type: "lohnabrechnung" as const,
    employer_name: "MUSTER TEMPORÄR AG",
    period_start: "2026-03-01",
    period_end: "2026-03-31",
    target_company: null,
    mission_reference: null,
    contract_document_id: null,
  };
  const empty = { target_company: null, mission_reference: null };

  it("del único contrato confirmado del empleador, sin pisar lo escrito", () => {
    expect(inheritFromContracts(upload, [contract])).toEqual({ target_company: "Muster Bau AG", mission_reference: "900001" });
    // otro destino escrito a mano es otra misión: no se le atribuye la referencia de este contrato
    expect(inheritFromContracts({ ...upload, target_company: "Otra" }, [contract])).toEqual({ target_company: "Otra", mission_reference: null });
    expect(inheritFromContracts({ ...upload, target_company: "muster bau ag" }, [contract]).mission_reference).toBe("900001");
  });

  it("no hereda si hay duda, si está pendiente o si el documento es un contrato", () => {
    const other = { ...contract, id: "d", target_company: "Segunda AG", mission_reference: "1" };
    expect(inheritFromContracts(upload, [contract, other])).toEqual(empty);
    expect(inheritFromContracts(upload, [{ ...contract, verification_status: "pending" }])).toEqual(empty);
    expect(inheritFromContracts({ ...upload, doc_type: "einsatzvertrag" }, [contract])).toEqual(empty);
  });

  it("el contrato relacionado elegido manda", () => {
    const other = { ...contract, id: "d", target_company: "Segunda AG" };
    expect(inheritFromContracts({ ...upload, contract_document_id: "d" }, [contract, other]).target_company).toBe("Segunda AG");
  });

  it("al cruzar después, el historial deriva la empresa de destino sin modificar la evidencia", () => {
    const slip = { ...demo.documents[1]!, id: "slip", employer_name: "Muster Temporär AG", target_company: null, contract_document_id: null };
    const entry = { ...demo.entries[0]!, document_id: "slip" };
    const data = { documents: [slip, contract], entries: [entry], permit: null };
    expect(filterHistory(data, EMPTY_FILTERS)[0]!.target_company).toBe("Muster Bau AG");
  });
});
