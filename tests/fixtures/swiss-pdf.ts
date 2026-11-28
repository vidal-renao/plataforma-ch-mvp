/** Documentos suizos ANÓNIMOS e inventados, generados como PDF real para el parser local. */
import { PDFDocument, StandardFonts } from "pdf-lib";

/** Cada fila es una línea; un array separa columnas. */
export type Row = string | string[];

export async function swissPdf(rows: Row[], { size = 10, step = 22 } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  rows.forEach((row, i) => {
    const columns = typeof row === "string" ? [row] : row;
    columns.forEach((text, c) => page.drawText(text, { x: c === 0 ? 50 : 230 + (c - 1) * 90, y: 790 - i * step, size, font }));
  });
  return pdf.save();
}

export const PAYSLIP: Row[] = [
  "Lohnabrechnung März 2026",
  "Arbeitgeber: Temporär AG Basel",
  "Einsatzbetrieb: Pharma Logistik BS",
  "Periode: 01.03.2026 - 31.03.2026",
  "Auszahlungsdatum: 05.04.2026",
  ["Lohnart", "Menge", "Ansatz", "Betrag CHF"],
  ["Normalstunden 01.03.-20.03.2026", "120.00 Std.", "35.00", "4'200.00"],
  ["Krankentaggeld 21.03.-31.03.2026", "40.00 Std.", "28.00", "1'120.00"],
  ["Unfall-Taggeld", "2 Tage", "180.00", "360.00"],
  ["Ferienentschädigung 8.33%", "", "", "349.85"],
  ["KTG Krankentaggeld Versicherung Abzug", "1.50%", "", "-63.00"],
  ["AHV Beitrag", "5.30%", "", "-319.65"],
  ["Total Auszahlung", "", "", "5'647.20"],
];

export const EINSATZVERTRAG: Row[] = [
  "Einsatzvertrag",
  "zum Rahmenvertrag vom 02.01.2026",
  "Arbeitgeber: Temporär AG Basel",
  "Einsatzbetrieb: Pharma Logistik BS",
  "Einsatzbeginn: 01.03.2026",
  "Einsatzende: 31.05.2026",
  "Stundenlohn CHF 35.00, Normalstunden 42 Stunden pro Woche",
];

export const RAHMENVERTRAG: Row[] = ["Rahmenvertrag für Temporärarbeit", ["Personalverleiher:", "Temporär AG Basel"], "Vertragsdauer: 01.01.2026 bis 31.12.2026"];
