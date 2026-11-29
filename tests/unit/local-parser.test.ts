/** T3.2 (EARS-DOC-001/002, LEG-001): parser PDF local, gratuito y sin red. Todo es propuesta. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExtractor } from "@/services/extraction";
import { localExtractor } from "@/services/extraction/local-parser";
import { parseSwissDocument } from "@/services/extraction/parse-swiss";
import { readPdfRows } from "@/services/extraction/pdf-text";
import { ExtractionResultSchema, type ExtractionResult } from "@/services/extraction/types";
import { proposalsFrom } from "@/services/ingestion/auto-propose";
import { EINSATZVERTRAG, PAYSLIP, RAHMENVERTRAG, swissPdf, type Row } from "../fixtures/swiss-pdf";

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("network is forbidden");
  });
});
afterEach(() => vi.unstubAllGlobals());

const parse = async (rows: Row[], docType: "lohnabrechnung" | "otro" | "arztzeugnis" = "otro") =>
  localExtractor.extract({ bytes: await swissPdf(rows), mime: "application/pdf", docType });
const header = (r: ExtractionResult) => Object.fromEntries(r.fields.map((f) => [f.field_name, f.value]));
const lines = (r: ExtractionResult) => (r.lines ?? []).map((l) => Object.fromEntries(l.fields.map((f) => [f.field_name, f.value])));

describe("EARS-DOC-002 — nómina", () => {
  it("detecta tipo, metadatos y todas las líneas, sin deducciones ni totales", async () => {
    const r = await parse(PAYSLIP);
    ExtractionResultSchema.parse(r);
    expect(r.doc_type).toBe("lohnabrechnung");
    expect(header(r)).toMatchObject({
      employer_name: "Temporär AG Basel",
      target_company: "Pharma Logistik BS",
      period_start: "2026-03-01",
      period_end: "2026-03-31",
    });
    expect(lines(r)).toEqual([
      { entry_type: "normalstunden", accrual_start: "2026-03-01", accrual_end: "2026-03-20", settlement_date: "2026-04-05", quantity: 120, unit: "hours", amount_chf: 4200 },
      { entry_type: "krankentaggeld", accrual_start: "2026-03-21", accrual_end: "2026-03-31", settlement_date: "2026-04-05", quantity: 40, unit: "hours", amount_chf: 1120 },
      { entry_type: "unfall_taggeld", accrual_start: "2026-03-01", accrual_end: "2026-03-31", settlement_date: "2026-04-05", quantity: 2, unit: "days", amount_chf: 360 },
      { entry_type: "ferien", accrual_start: "2026-03-01", accrual_end: "2026-03-31", settlement_date: "2026-04-05", quantity: 349.85, unit: "chf", amount_chf: 349.85 },
    ]);
    // la primera línea rellena el formulario de revisión
    expect(header(r)).toMatchObject({ entry_type: "normalstunden", quantity: 120 });
  });

  it("las coordenadas siguen la posición real en la página (origen arriba)", async () => {
    const r = await parse(PAYSLIP);
    const boxes = r.lines!.map((l) => l.fields[0]!.bounding_box);
    expect(boxes.map((b) => b.y)).toEqual([...boxes.map((b) => b.y)].sort((a, b) => a - b));
    // séptima fila: base en y=790-6*22=658 sobre 842
    expect(boxes[0]!.y).toBeGreaterThan(0.19);
    expect(boxes[0]!.y).toBeLessThan(0.22);
  });

  it("sin fecha de pago no se inventa: la línea queda incompleta y no genera propuesta", async () => {
    const r = await parse(PAYSLIP.filter((row) => !String(row).startsWith("Auszahlungsdatum")));
    expect(lines(r)).toHaveLength(4);
    expect(lines(r)[0]).not.toHaveProperty("settlement_date");
    expect(proposalsFrom(r)).toEqual([]);
  });

  it("genera una propuesta por línea completa, con el esquema de revisión", async () => {
    const proposals = proposalsFrom(await parse(PAYSLIP));
    expect(proposals.map((p) => [p.entry_type, p.quantity, p.unit])).toEqual([
      ["normalstunden", 120, "hours"],
      ["krankentaggeld", 40, "hours"],
      ["unfall_taggeld", 2, "days"],
      ["ferien", 349.85, "chf"],
    ]);
  });

  it("decimales con coma, apóstrofo tipográfico y líneas negativas descartadas", async () => {
    const r = await parse(
      ["Lohnabrechnung", "Monat: Februar 2026", "Valuta: 25.02.2026", ["Normalstunden", "152,50 h", "30.00", "4’575.00"], ["Normalstunden Korrektur", "-8.00 h", "30.00", "-240.00"]],
    );
    expect(lines(r)).toEqual([
      { entry_type: "normalstunden", accrual_start: "2026-02-01", accrual_end: "2026-02-28", settlement_date: "2026-02-25", quantity: 152.5, unit: "hours", amount_chf: 4575 },
    ]);
  });

  it("una fecha imposible no se acepta", async () => {
    const r = await parse(["Lohnabrechnung", "Periode: 01.02.2026 - 31.02.2026", "Auszahlung: 05.03.2026"]);
    expect(header(r)).not.toHaveProperty("period_end");
  });
});

describe("EARS-LEG-002 — contratos", () => {
  it("Einsatzvertrag: prevalece el título aunque cite el Rahmenvertrag; nunca propone apuntes", async () => {
    const r = await parse(EINSATZVERTRAG);
    expect(r.doc_type).toBe("einsatzvertrag");
    expect(header(r)).toEqual({
      employer_name: "Temporär AG Basel",
      target_company: "Pharma Logistik BS",
      period_start: "2026-03-01",
      period_end: "2026-05-31",
    });
    expect(r.lines).toEqual([]);
    expect(proposalsFrom(r)).toEqual([]);
  });

  it("Rahmenvertrag con etiqueta en columna aparte", async () => {
    const r = await parse(RAHMENVERTRAG);
    expect(r.doc_type).toBe("rahmenvertrag");
    expect(header(r)).toMatchObject({ employer_name: "Temporär AG Basel", period_start: "2026-01-01", period_end: "2026-12-31" });
  });
});

describe("EARS-SEC-002 — local y gratuito", () => {
  it("es el predeterminado, no es externo y funciona con la red cortada", async () => {
    expect(getExtractor({}).provider).toBe("local-parser");
    expect(getExtractor({ EXTRACTION_PROVIDER: "local-parser" })).toBe(localExtractor);
    expect(localExtractor.external).toBe(false);
  });

  it("imagen: propuesta vacía, sin datos inventados", async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    await expect(localExtractor.extract({ bytes, mime: "image/png", docType: "lohnabrechnung" })).resolves.toEqual({ fields: [], lines: [] });
  });

  it("PDF corrupto: error tipado, sin datos inventados", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.4 basura");
    await expect(localExtractor.extract({ bytes, mime: "application/pdf", docType: "lohnabrechnung" })).rejects.toMatchObject({ kind: "invalid" });
  });

  it("no altera los bytes recibidos", async () => {
    const bytes = await swissPdf(PAYSLIP);
    const copy = bytes.slice();
    await localExtractor.extract({ bytes, mime: "application/pdf", docType: "lohnabrechnung" });
    expect(bytes).toEqual(copy);
  });
});

describe("auditoría Opus — no inventar ni bloquear el servidor", () => {
  const one = async (...row: string[]) =>
    lines(await parse(["Lohnabrechnung März 2026", "Auszahlung: 05.04.2026", row]));
  const values = async (...row: string[]) => (await one(...row)).map((l) => [l.entry_type, l.quantity, l.unit, l.amount_chf]);

  it("el código de lohnart no es la cantidad", async () => {
    expect(await values("100", "Normalstunden", "168.00", "32.50", "5'460.00")).toEqual([["normalstunden", 168, "hours", 5460]]);
    expect(await values("100 Normalstunden", "168.00", "32.50", "5'460.00")).toEqual([["normalstunden", 168, "hours", 5460]]);
  });

  it("una columna vecina (deducción o complemento) no aporta importes", async () => {
    expect(await values("Grundlohn", "5'000.00", "Quellensteuer", "450.00")).toEqual([["lohn_basis", 5000, "chf", 5000]]);
    expect(await values("Monatslohn", "5'000.00", "Kinderzulage", "215.00")).toEqual([["lohn_basis", 5000, "chf", 5000]]);
  });

  it("las fechas parciales no son importes", async () => {
    expect(await values("Ferien 5 Tage vom 3.8. bis 7.8.")).toEqual([["ferien", 5, "days", undefined]]);
  });

  it.each([
    "Normalstunden Soll / Ist 176 168",
    "Unfall (Krankentaggeld) 3 Tage Lohnart 5100",
    "Nachzahlung Normalstunden Februar 8 Std",
    "Korrektur Normalstunden 8 Std",
    "Quellensteuer auf Krankentaggeld 120.00",
  ])("ambiguo o corrección, no genera apunte: %s", async (row) => {
    expect(await one(row)).toEqual([]);
  });

  it("una ristra enorme de dígitos no bloquea", async () => {
    const rows = [{ page: 1, text: `Normalstunden ${"1".repeat(100_000)}`, cells: [`Normalstunden ${"1".repeat(100_000)}`], box: { x: 0, y: 0, w: 0.5, h: 0.1 } }];
    const started = performance.now();
    parseSwissDocument(rows, "lohnabrechnung");
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("el texto extraído de un PDF se recorta", async () => {
    const rows = await readPdfRows(await swissPdf([`Normalstunden ${"1".repeat(5_000)}`]));
    expect(Math.max(...rows.map((r) => r.text.length))).toBeLessThanOrEqual(400);
  });
});
