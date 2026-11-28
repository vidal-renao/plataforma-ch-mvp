/**
 * Nóminas con tabla `Bezeichnung | … | Betrag | …` (Personalverleih). Las columnas numéricas son
 * `[Basis %] Anzahl Ansatz Total` o `Anzahl Ansatz Total`. Solo transcribe: nada se calcula ni se inventa.
 */
import type { LedgerEntry } from "@/domain/schemas";
import type { TextRow } from "./pdf-text";

export interface TableLine {
  type: LedgerEntry["entry_type"];
  quantity: number;
  unit: LedgerEntry["unit"];
  amount: number;
  /** Rango propio de la línea o de su semana; sin él vale el periodo de la nómina. */
  range?: [string, string];
  row: TextRow;
}

export const isTableHeader = (row: TextRow) =>
  /^bezeichnung$/i.test(row.cells[0] ?? "") && row.cells.some((c) => /^betrag$/i.test(c));

const CONCEPTS: [RegExp, LedgerEntry["entry_type"]][] = [
  [/unfall[- ]?taggeld|uvg[- ]?taggeld|suva[- ]?taggeld/i, "unfall_taggeld"],
  [/krankentaggeld|krankengeld|ktg[- ]?taggeld/i, "krankentaggeld"],
  [/13\.\s*(monatslohn|monatsgehalt)/i, "dreizehnter"],
  [/feiertag/i, "feiertag"],
  [/ferien/i, "ferien"],
  // suplementos cotizables; las dietas (`spesen`) están exentas y no son apuntes
  [/(baustellen|schicht|nacht|sonntags|schmutz|erschwernis)zulage/i, "zulage"],
  [/normalstunden|normalarbeitsstunden|arbeitsstunden|basislohn/i, "normalstunden"],
  [/grundlohn|monatslohn/i, "lohn_basis"],
];
const SKIP = /total|summe|saldo|spesen|abzug|beitrag|prämie|versicherung|rückbehalt|vorschuss|konto|korr|nachzahlung|storno|negative/i;
const PAYOUT = /^auszahlung ferien/i;
const NUMERIC = /^\(?-?(?:\d{1,3}(?:['’]\d{3})+|\d+)(?:[.,]\d+)?-?\)?$/;
const MAX_HOURS = 400;

const toNumber = (raw: string) => Number(raw.replace(/[()'’]/g, "").replace(",", ".").replace(/^(.*)-$/, "-$1"));

export function tableLines(rows: readonly TextRow[], rangeIn: (text: string) => [string, string] | undefined): TableLine[] {
  const lines: TableLine[] = [];
  let week: [string, string] | undefined;
  let last: TableLine | undefined;
  let withheld = 0;

  for (const row of rows) {
    const label = row.cells[0] ?? "";
    // cabecera de bloque semanal; "Woche(n) 18,19" sin fechas anula el rango anterior
    if (/^wo(\.|che)/i.test(label)) {
      week = rangeIn(row.text);
      last = undefined;
      continue;
    }
    // fila que solo trae un rango: es el de la línea inmediatamente anterior
    const alone = row.cells.length === 1 && /^[\d.]+\s*(-|–|bis)\s*[\d.]+$/.test(label) ? rangeIn(label) : undefined;
    if (alone && last) {
      last.range = alone;
      continue;
    }
    last = undefined;
    const values = row.cells.slice(1);
    if (/^rückbehalt ferien/i.test(label)) {
      withheld += Math.abs(toNumber(values.at(-1) ?? "0")) || 0;
      week = undefined;
      continue;
    }
    if (/^bruttolohn/i.test(label)) week = undefined;
    const payout = PAYOUT.test(label);
    if (!payout && (SKIP.test(label) || /guthaben/i.test(label))) continue;
    let type = CONCEPTS.find(([pattern]) => pattern.test(label))?.[1];
    if (!type || values.length < 3 || values.length > 4 || !values.every((v) => NUMERIC.test(v))) continue;

    const [count, , total] = (values.length === 4 ? values.slice(1) : values) as [string, string, string];
    const retained = total.startsWith("(");
    const quantity = toNumber(count);
    const amount = toNumber(total);
    if (!(amount > 0) || !(quantity > 0)) continue;
    // entre paréntesis = se retiene: solo existe como concepto propio para las vacaciones
    if (retained) {
      if (type !== "ferien") continue;
      type = "ferien_rueckbehalt";
    }

    let line: TableLine;
    if (type === "normalstunden") {
      if (quantity > MAX_HOURS) continue;
      line = { type, quantity, unit: "hours", amount, row };
    } else if (type === "krankentaggeld" || type === "unfall_taggeld" || (type === "ferien" && payout && quantity !== 1)) {
      line = { type, quantity, unit: "days", amount, row };
    } else {
      line = { type, quantity: amount, unit: "chf", amount, row };
    }
    line.range = week;
    lines.push(line);
    last = line;
  }

  // "Rückbehalt Ferienguthaben" igual a la suma de la compensación devengada: no se ha pagado
  const accrued = lines.filter((l) => l.type === "ferien" && l.unit === "chf" && !PAYOUT.test(l.row.cells[0]!));
  if (withheld > 0 && Math.abs(accrued.reduce((sum, l) => sum + l.amount, 0) - withheld) < 0.06) {
    for (const line of accrued) line.type = "ferien_rueckbehalt";
  }
  return lines;
}
