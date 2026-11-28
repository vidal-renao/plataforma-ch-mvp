/**
 * Patrones de documentos laborales suizos. Funciones puras. Solo transcribe lo impreso: si algo no consta o es
 * ambiguo, se omite para que lo complete la persona. La confianza es una heurística, no una probabilidad.
 */
import type { DocumentRecord, LedgerEntry } from "@/domain/schemas";
import { isTableHeader, tableLines } from "./parse-payslip-table";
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
  // solo la fila que es el título: "Kündigungsfrist" o una frase que la mencione no cuentan
  [/^kündigung(\s+(des|vom|ihres|einsatzvertrag|arbeitsvertrag|arbeitsverhältnis)\b.*)?$/i, "termination_notice"],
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
    ...bound("period_start", "einsatzbeginn|einsatz ab|vertragsbeginn|arbeitsbeginn|beginn|eintritt|eintrittsdatum"),
    ...bound("period_end", "einsatzende|vertragsende|ende|befristet bis|austritt|austrittsdatum"),
  ];
}

const COMPANY = /\b(AG|GmbH|SA|Sàrl|KLG)$/;
const POSTCODE = /(?:^|[\s,])(?:CH-)?[1-9]\d{3}\s+\p{L}/u;

/** Empleador: etiqueta; si no, razón social en la cabecera; si no, en un pie de página con su dirección. */
function employerIn(rows: readonly TextRow[], target: TextRow | undefined) {
  const labelledOne = labelled(
    rows,
    "arbeitgeber(?:in)?|personalverleiher|personalverleihfirma|personalverleih|verleihbetrieb|verleiher|firma|zwischen",
  );
  if (labelledOne) return { ...labelledOne, confidence: 0.9 };
  for (const row of rows.slice(0, 10)) {
    const cell = row === target ? undefined : row.cells.find((c) => COMPANY.test(c) && c.length <= 80);
    if (cell) return { value: cell, row, confidence: 0.5 };
  }
  const footer = [...rows].reverse().find((r) => r !== target && COMPANY.test(r.cells[0] ?? "") && r.cells.slice(1).some((c) => POSTCODE.test(c)));
  return footer && { value: footer.cells[0]!, row: footer, confidence: 0.6 };
}

const withComma = (text: string) => text.replace(/(?<![,])\s+(?=(?:CH-)?[1-9]\d{3}\s+\p{L})/u, ", ");

/** Dirección junto a la razón social (misma fila o las siguientes). La del destinatario nunca va detrás. */
function addressOf(rows: readonly TextRow[], employer: string): { value: string; row: TextRow } | undefined {
  for (const [i, row] of rows.entries()) {
    const at = row.cells.indexOf(employer);
    if (at < 0) continue;
    const rest = row.cells.slice(at + 1);
    if (rest.some((c) => POSTCODE.test(c))) return { value: rest.join(", ").slice(0, 300), row };
    let street = "";
    for (const next of rows.slice(i + 1, i + 3)) {
      const text = next.cells[0] ?? "";
      if (POSTCODE.test(text)) {
        const complete = /\d.*[\s,](?:CH-)?[1-9]\d{3}\s/.test(text);
        if (complete) return { value: withComma(text), row: next };
        if (street) return { value: `${street}, ${text}`, row: next };
        break;
      }
      if (!/^\p{L}.*\s\d+\s?[a-z]?$/iu.test(text)) break;
      street = text;
    }
  }
  return undefined;
}

const ISSUED = /^\p{Lu}[\p{L}. -]{1,40}?,\s*(\d{1,2}\.\d{1,2}\.\d{4})$/u;

/** Fecha de emisión en cabecera: "Ort, DD.MM.YYYY". */
function issueDate(rows: readonly TextRow[]) {
  for (const row of rows) {
    for (const cell of row.cells) {
      const found = ISSUED.exec(cell);
      const date = found && dateIn(found[1]!);
      if (date) return { date, row };
    }
  }
  return undefined;
}

/** Kündigung: emisión y fecha efectiva; la fecha puede ir en la fila siguiente a "per". */
function terminationFields(rows: readonly TextRow[]): ExtractedField[] {
  const title = rows.findIndex((r) => /^kündigung/i.test(r.text));
  const body = rows.slice(title + 1);
  const at = body.findIndex((r) => /\b(per|auf den)\b/i.test(r.text));
  const row = at < 0 ? undefined : body.slice(at, at + 3).find((r) => dateIn(r.text));
  if (!row) return [];
  const end = dateIn(row.text.slice(Math.max(0, row.text.search(/\b(per|auf den)\b/i))))!;
  const issued = issueDate(rows);
  return [
    field("period_start", issued && issued.date <= end ? issued.date : end, issued?.row ?? row, 0.7),
    field("period_end", end, row, 0.85),
  ];
}

function headerFields(rows: readonly TextRow[], type: DocType): ExtractedField[] {
  const out: ExtractedField[] = [];
  const target = labelled(rows, "einsatzbetrieb|einsatzfirma|kundenbetrieb|entleihbetrieb|entleiher");
  const employer = employerIn(rows, target?.row);
  if (employer) {
    out.push(field("employer_name", employer.value, employer.row, employer.confidence));
    const address = addressOf(rows, employer.value);
    if (address) out.push(field("employer_address", address.value, address.row, 0.6));
  }
  if (target) {
    // "Empresa AG, Calle 1, 4000 Ciudad": solo la razón social
    const name = target.value.split(",")[0]!.trim();
    out.push(field("target_company", COMPANY.test(name) ? name : target.value, target.row, 0.9));
  }
  if (isContractType(type)) {
    for (const row of rows.slice(0, 8)) {
      const found = /(?:einsatz|arbeits)vertrag\s*(?:nr\.?\s*:?)?\s*(\d{4,10})\b/i.exec(row.text);
      if (!found) continue;
      out.push(field("mission_reference", found[1]!, row, 0.8));
      break;
    }
  }
  return [...out, ...(type === "termination_notice" ? terminationFields(rows) : periodFields(rows, type === "lohnabrechnung"))];
}

const isContractType = (type: DocType) =>
  type === "rahmenvertrag" || type === "einsatzvertrag" || type === "arbeitsvertrag" || type === "unbefristet";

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

/** Fecha de liquidación: la de pago impresa; si no consta, la de emisión, con menos confianza. */
function settlementIn(rows: readonly TextRow[]) {
  const payment = labelled(rows, "auszahlungsdatum|auszahlung|zahlungsdatum|valuta|zahltag|abrechnungsdatum");
  const paid = payment && dateIn(payment.value);
  if (paid) return { date: paid, row: payment.row, confidence: 0.85 };
  const issued = issueDate(rows);
  return issued && { ...issued, confidence: 0.6 };
}

function tableEntries(rows: readonly TextRow[], header: readonly ExtractedField[]) {
  const value = (name: Name) => header.find((f) => f.field_name === name)?.value as string | undefined;
  const settlement = settlementIn(rows);
  return tableLines(rows, rangeIn).map((line) => {
    const [from, to] = line.range ?? [value("period_start"), value("period_end")];
    const confidence = line.range ? 0.9 : 0.5;
    return {
      fields: [
        field("entry_type", line.type, line.row, 0.85),
        ...(from && to ? [field("accrual_start", from, line.row, confidence), field("accrual_end", to, line.row, confidence)] : []),
        ...(settlement ? [field("settlement_date", settlement.date, settlement.row, settlement.confidence)] : []),
        field("quantity", line.quantity, line.row, 0.8),
        field("unit", line.unit, line.row, 0.8),
        field("amount_chf", line.amount, line.row, 0.75),
      ],
    };
  });
}

function entryLines(rows: readonly TextRow[], header: readonly ExtractedField[]) {
  const value = (name: Name) => header.find((f) => f.field_name === name)?.value as string | undefined;
  const settlement = settlementIn(rows);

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
      ...(settlement ? [field("settlement_date", settlement.date, settlement.row, settlement.confidence)] : []),
      field("quantity", numbers.quantity, row, 0.8),
      field("unit", numbers.unit, row, 0.8),
      ...(numbers.amount_chf === null ? [] : [field("amount_chf", numbers.amount_chf, row, 0.7)]),
    ];
    return [{ fields }];
  });
}

export function parseSwissDocument(input: readonly TextRow[], declared: DocType): ExtractionResult {
  const rows = input.map((r) => ({
    ...r,
    text: r.text.slice(0, MAX_ROW),
    // algunos pies de página separan las columnas con "|" dentro de un mismo texto
    cells: r.cells.flatMap((c) => c.slice(0, MAX_ROW).split(" | ")),
  }));
  let detected = detectType(rows);
  // un "contrato de trabajo" con Einsatzbetrieb es el contrato de misión de un Personalverleih
  const mission = labelled(rows, "einsatzbetrieb|einsatzfirma");
  if (mission && (detected === "arbeitsvertrag" || detected === "unbefristet")) detected = "einsatzvertrag";
  const type = detected ?? declared;
  const duration = labelled(rows, "(?:vorgesehene )?(?:einsatzdauer|vertragsdauer|dauer)");
  const openEnded = isContractType(type) && (type === "unbefristet" || /unbefristet/i.test(duration?.value ?? ""));
  const header = headerFields(rows, type).filter((f) => !(openEnded && f.field_name === "period_end"));
  const lines =
    type === "lohnabrechnung"
      ? (rows.some(isTableHeader) ? tableEntries(rows, header) : entryLines(rows, header)).slice(0, 200)
      : [];
  // en una nómina, la fecha de liquidación se muestra aunque no haya líneas
  const settlement = type === "lohnabrechnung" ? settlementIn(rows) : undefined;
  const first = lines[0]?.fields ?? (settlement ? [field("settlement_date", settlement.date, settlement.row, settlement.confidence)] : []);
  return {
    ...(detected ? { doc_type: detected } : {}),
    ...(openEnded ? { open_ended: true } : {}),
    // la primera línea rellena el formulario de revisión
    fields: [...header, ...first],
    lines,
  };
}
