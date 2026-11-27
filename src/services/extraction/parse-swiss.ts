/**
 * Patrones de documentos laborales suizos. Funciones puras. Solo transcribe lo impreso: si algo no consta o es
 * ambiguo, se omite para que lo complete la persona. La confianza es una heurística, no una probabilidad.
 */
import type { DocumentRecord, LedgerEntry } from "@/domain/schemas";
import type { TextRow } from "./pdf-text";
import type { ExtractedField, ExtractionResult } from "./types";

type DocType = DocumentRecord["doc_type"];
type Name = ExtractedField["field_name"];

const field = (field_name: Name, value: string | number, row: TextRow, confidence: number): ExtractedField => ({
  field_name,
  value,
  confidence,
  page: row.page,
  bounding_box: row.box,
});

const TITLES: [RegExp, DocType][] = [
  [/rahmenvertrag/i, "rahmenvertrag"],
  [/einsatzvertrag/i, "einsatzvertrag"],
  [/arbeitgeberbescheinigung/i, "arbeitgeberbescheinigung"],
  [/lohnabrechnung|lohnblatt|gehaltsabrechnung/i, "lohnabrechnung"],
  [/arbeitsvertrag/i, "arbeitsvertrag"],
  [/arztzeugnis|arbeitsunfähigkeitszeugnis/i, "arztzeugnis"],
];

/** Manda el primer título en orden de lectura: un Einsatzvertrag suele citar su Rahmenvertrag después. */
function detectType(rows: readonly TextRow[]): DocType | undefined {
  for (const row of rows) {
    const found = TITLES.flatMap(([pattern, type]) => {
      const at = row.text.search(pattern);
      return at < 0 ? [] : [{ at, type }];
    }).sort((a, b) => a.at - b.at)[0];
    if (!found) continue;
    return found.type === "arbeitsvertrag" && rows.some((r) => /\bunbefristet/i.test(r.text)) ? "unbefristet" : found.type;
  }
  return undefined;
}

function iso(day: string, month: string, year: string): string | undefined {
  const value = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

const DATE = /(\d{1,2})\.(\d{1,2})\.(\d{4})/;
const RANGE = /(\d{1,2})\.(\d{1,2})\.(\d{4})?\s*(?:-|–|—|bis)\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/;

const dateIn = (text: string) => {
  const m = DATE.exec(text);
  return m ? iso(m[1]!, m[2]!, m[3]!) : undefined;
};
function rangeIn(text: string): [string, string] | undefined {
  const m = RANGE.exec(text);
  if (!m) return undefined;
  const from = iso(m[1]!, m[2]!, m[3] ?? m[6]!);
  const to = iso(m[4]!, m[5]!, m[6]!);
  return from && to && from <= to ? [from, to] : undefined;
}

/** Valor tras una etiqueta: "Etiqueta: valor" o etiqueta y valor en columnas distintas. */
function labelled(rows: readonly TextRow[], label: string): { value: string; row: TextRow } | undefined {
  const inline = new RegExp(`^(?:${label})\\s*:\\s*(.+)$`, "i");
  const alone = new RegExp(`^(?:${label})\\s*:?$`, "i");
  for (const row of rows) {
    for (const [i, cell] of row.cells.entries()) {
      const value = inline.exec(cell)?.[1] ?? (alone.test(cell) ? row.cells[i + 1] : undefined);
      if (value?.trim()) return { value: value.trim().slice(0, 200), row };
    }
  }
  return undefined;
}

const MONTHS = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];

function periodFields(rows: readonly TextRow[], payslip: boolean): ExtractedField[] {
  const both = (row: TextRow, from: string, to: string, confidence: number) => [
    field("period_start", from, row, confidence),
    field("period_end", to, row, confidence),
  ];
  for (const row of rows) {
    if (!/\b(lohnperiode|abrechnungsperiode|periode|einsatzdauer|vertragsdauer|dauer|zeitraum)\b/i.test(row.text)) continue;
    const range = rangeIn(row.text);
    if (range) return both(row, ...range, 0.9);
  }
  if (payslip) {
    const month = new RegExp(`(${MONTHS.join("|")})\\s+(\\d{4})`, "i");
    for (const row of rows) {
      const m = /lohnabrechnung|lohnblatt|monat|periode/i.test(row.text) ? month.exec(row.text) : null;
      if (!m) continue;
      const number = MONTHS.indexOf(m[1]!.toLowerCase()) + 1;
      const last = new Date(Date.UTC(Number(m[2]), number, 0)).getUTCDate();
      return both(row, iso("1", String(number), m[2]!)!, iso(String(last), String(number), m[2]!)!, 0.75);
    }
  }
  const bound = (name: "period_start" | "period_end", label: string) => {
    const found = labelled(rows, label);
    const date = found && dateIn(found.value);
    return date ? [field(name, date, found.row, 0.85)] : [];
  };
  return [
    ...bound("period_start", "einsatzbeginn|vertragsbeginn|arbeitsbeginn|beginn|eintritt|eintrittsdatum"),
    ...bound("period_end", "einsatzende|vertragsende|ende|befristet bis|austritt|austrittsdatum"),
  ];
}

function headerFields(rows: readonly TextRow[], payslip: boolean): ExtractedField[] {
  const out: ExtractedField[] = [];
  const target = labelled(rows, "einsatzbetrieb|einsatzfirma|kundenbetrieb|entleihbetrieb|entleiher");
  const employer = labelled(rows, "arbeitgeber(?:in)?|personalverleiher|personalverleihfirma|personalverleih|verleihbetrieb|verleiher|firma");
  if (employer) out.push(field("employer_name", employer.value, employer.row, 0.9));
  else {
    const company = /\b(AG|GmbH|SA|Sàrl|KLG)$/;
    for (const row of rows.slice(0, 10)) {
      const cell = row === target?.row ? undefined : row.cells.find((c) => company.test(c) && c.length <= 80);
      if (cell) {
        out.push(field("employer_name", cell, row, 0.5));
        break;
      }
    }
  }
  if (target) out.push(field("target_company", target.value, target.row, 0.9));
  return [...out, ...periodFields(rows, payslip)];
}

const CONCEPTS: [RegExp, LedgerEntry["entry_type"]][] = [
  [/unfall[- ]?taggeld|uvg[- ]?taggeld|suva[- ]?taggeld/i, "unfall_taggeld"],
  [/krankentaggeld|krankengeld|ktg[- ]?taggeld/i, "krankentaggeld"],
  [/\b(normalstunden|normalarbeitsstunden|arbeitsstunden)\b/i, "normalstunden"],
  [/\bferien(lohn|entschädigung|geld|zuschlag|tage|bezug)?\b/i, "ferien"],
  [/\b(grundlohn|monatslohn|basislohn)\b/i, "lohn_basis"],
];
/** Deducciones y primas, en cualquier columna: una prima KTG no es un subsidio cobrado. */
const DEDUCTION = /abzug|beitrag|prämie|versicherung|storno/i;
/** En el propio concepto: totales, objetivos, complementos y correcciones (estas exigen enlazar su original). */
const NOT_AN_ENTRY = /total|summe|saldo|guthaben|anspruch|pro (woche|monat|stunde)|soll|zulage|steuer|lohnart|nachzahlung|korrektur/i;
const UNIT_WORDS = /^(std|stunden|tag|tage|chf)$/i;

/** Tope por fila: el análisis es síncrono y una línea enorme bloquearía el servidor. */
export const MAX_ROW = 400;

/**
 * Concepto de la fila y el texto del que pueden salir sus números: desde el concepto (sin el código de la
 * izquierda) y solo las columnas siguientes sin otra etiqueta (la columna vecina es otro apunte o deducción).
 */
function conceptIn(row: TextRow) {
  if (DEDUCTION.test(row.text)) return null;
  for (const [i, cell] of row.cells.entries()) {
    for (const [pattern, type] of CONCEPTS) {
      const match = pattern.exec(cell);
      if (!match) continue;
      const own: string[] = [];
      for (const next of row.cells.slice(i + 1)) {
        if ((next.match(/\p{L}{3,}/gu) ?? []).some((word) => !UNIT_WORDS.test(word))) break;
        own.push(next);
      }
      if (NOT_AN_ENTRY.test([cell, ...own].join(" "))) return null;
      return { type, text: [cell.slice(match.index), ...own].join(" ") };
    }
  }
  return null;
}

const NUMBER = /(?<![\w.,'’])-?(?:\d{1,3}(?:['’]\d{3})+|\d+)(?:[.,]\d+)?-?(?![\d'’])/g;
const toNumber = (raw: string) => Number(raw.replace(/['’]/g, "").replace(",", ".").replace(/^(.*)-$/, "-$1"));
const UNIT = /^\s*(std\.?|stunden|h\b|tage?\b)/i;
const RATE = /(à|@|×|\bx|chf\s*\/\s*(std|h|tag)\.?)\s*(chf\s*)?$/i;
const MAX_HOURS = 400;

function amounts(text: string, type: LedgerEntry["entry_type"]) {
  const clean = text
    .replace(new RegExp(RANGE, "g"), " ")
    .replace(new RegExp(DATE, "g"), " ")
    // fechas sin año ("3.8.") y porcentajes
    .replace(/(?<![\d.,'’])\d{1,2}\.\d{1,2}\.(?!\d)/g, " ")
    .replace(/(?<![\d.,])-?\d+(?:[.,]\d+)?\s*%/g, " ");
  const found = [...clean.matchAll(NUMBER)].map((m) => ({
    value: toNumber(m[0]),
    before: clean.slice(0, m.index),
    unit: UNIT.exec(clean.slice(m.index + m[0].length))?.[1]?.toLowerCase(),
  }));
  // las correcciones necesitan enlazar su original: nunca se crean solas
  if (found.length === 0 || found.some((n) => n.value < 0)) return null;

  const marked = found.find((n) => n.unit);
  if (marked && type !== "lohn_basis") {
    const rest = found.filter((n) => n !== marked);
    const last = rest.at(-1);
    const amount = !last || (rest.length === 1 && RATE.test(last.before)) ? null : last.value;
    return { quantity: marked.value, unit: marked.unit!.startsWith("t") ? "days" : "hours", amount_chf: amount };
  }
  if (type === "normalstunden") {
    if (found[0]!.value > MAX_HOURS) return null;
    return { quantity: found[0]!.value, unit: "hours", amount_chf: found.length >= 3 ? found.at(-1)!.value : null };
  }
  const total = found.at(-1)!.value;
  return { quantity: total, unit: "chf", amount_chf: total };
}

function entryLines(rows: readonly TextRow[], header: readonly ExtractedField[]) {
  const value = (name: Name) => header.find((f) => f.field_name === name)?.value as string | undefined;
  const payment = labelled(rows, "auszahlungsdatum|auszahlung|zahlungsdatum|valuta|zahltag|abrechnungsdatum");
  const settlement = payment && dateIn(payment.value);

  return rows.flatMap((row) => {
    const concept = conceptIn(row);
    const numbers = concept && amounts(concept.text, concept.type);
    if (!concept || !numbers || numbers.quantity <= 0) return [];
    const { type } = concept;
    const own = rangeIn(row.text);
    const [from, to] = own ?? [value("period_start"), value("period_end")];
    const accrual = from && to ? [field("accrual_start", from, row, own ? 0.9 : 0.5), field("accrual_end", to, row, own ? 0.9 : 0.5)] : [];
    const fields = [
      field("entry_type", type, row, 0.85),
      ...accrual,
      ...(settlement ? [field("settlement_date", settlement, payment.row, 0.85)] : []),
      field("quantity", numbers.quantity, row, 0.8),
      field("unit", numbers.unit, row, 0.8),
      ...(numbers.amount_chf === null ? [] : [field("amount_chf", numbers.amount_chf, row, 0.7)]),
    ];
    return [{ fields }];
  });
}

export function parseSwissDocument(input: readonly TextRow[], declared: DocType): ExtractionResult {
  const rows = input.map((r) => ({ ...r, text: r.text.slice(0, MAX_ROW), cells: r.cells.map((c) => c.slice(0, MAX_ROW)) }));
  const detected = detectType(rows);
  const payslip = (detected ?? declared) === "lohnabrechnung";
  const header = headerFields(rows, payslip);
  const lines = payslip ? entryLines(rows, header).slice(0, 200) : [];
  return {
    ...(detected ? { doc_type: detected } : {}),
    // la primera línea rellena el formulario de revisión
    fields: [...header, ...(lines[0]?.fields ?? [])],
    lines,
  };
}
