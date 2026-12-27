/**
 * Presentación de la revisión (EARS-DOC-002): formato suizo y el mismo orden que el original, para que la persona
 * pueda comparar antes de confirmar. Solo presentación: no cambia ningún dato.
 */
import { LedgerEntrySchema, type LedgerEntry } from "@/domain/schemas";

/** "2026-03-01" → "01.03.2026", sin pasar por Date (no hay zona horaria que lo mueva). */
export const formatDate = (iso: string) => iso.split("-").reverse().join(".");

export function formatChf(value: number): string {
  // la base guarda 4 decimales: no se redondea lo que la persona va a confirmar (mínimo 2, sin ceros sobrantes)
  const [whole, cents] = Math.abs(value).toFixed(4).replace(/0{1,2}$/, "").split(".") as [string, string];
  return `CHF ${value < 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+$)/g, "'")}.${cents}`;
}

/** Cantidad y, si aporta algo distinto, importe. */
export function amounts(quantity: number, unit: LedgerEntry["unit"], unitLabel: string, amountChf: number | null): string[] {
  const first = unit === "chf" ? formatChf(quantity) : `${quantity} ${unitLabel}`;
  const second = amountChf === null || (unit === "chf" && amountChf === quantity) ? [] : [formatChf(amountChf)];
  return [first, ...second];
}

const finite = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Como `amounts`, para una línea leída: lo que no sea un número se muestra como ausente. */
export function lineAmounts(quantity: unknown, unit: LedgerEntry["unit"], unitLabel: string, amountChf: unknown): string[] {
  const q = finite(quantity);
  const amount = finite(amountChf);
  if (q !== null) return amounts(q, unit, unitLabel, amount);
  return [unit === "chf" ? "CHF —" : `— ${unitLabel}`, ...(amount === null ? [] : [formatChf(amount)])];
}

/** Sin validar el signo: una rectificación negativa también tiene su sitio en el documento. */
const key = (e: Record<string, unknown>) => [e.entry_type, e.accrual_start, e.accrual_end, Number(e.quantity), e.unit].join("|");

/** Primero lo que está en el documento, en su orden; el resto por devengo y concepto. */
export function orderEntries(entries: readonly LedgerEntry[], detected: readonly Record<string, unknown>[]): LedgerEntry[] {
  const inDocument = detected.map(key);
  const position = (e: LedgerEntry) => {
    const at = inDocument.indexOf(key(e));
    return at < 0 ? inDocument.length : at;
  };
  const concept = (e: LedgerEntry) => LedgerEntrySchema.shape.entry_type.options.indexOf(e.entry_type);
  return [...entries].sort(
    (a, b) => position(a) - position(b) || a.accrual_start.localeCompare(b.accrual_start) || concept(a) - concept(b),
  );
}
