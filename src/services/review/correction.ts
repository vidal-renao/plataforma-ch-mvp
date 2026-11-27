/**
 * EARS-FLT-003: validación de correcciones y de la edición de propuestas. Un asiento confirmado nunca se
 * modifica: se añade otro vinculado. La base de datos impone lo mismo (triggers y RLS).
 */
import { z } from "zod";
import type { LedgerEntry } from "@/domain/schemas";
import { parseEntry } from "./proposal";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const positive = z.preprocess((v) => (text(v) === "" ? Number.NaN : Number(text(v))), z.number().positive().max(1_000_000));
const amount = z.preprocess((v) => (text(v) === "" ? null : Number(text(v))), z.number().nonnegative().max(10_000_000).nullable());

const Correction = z
  .object({
    quantity: positive,
    amount_chf: amount,
    accrual_start: z.iso.date(),
    accrual_end: z.iso.date(),
    settlement_date: z.iso.date(),
    note: z.preprocess((v) => text(v) || null, z.string().max(300).nullable()),
  })
  .refine((c) => c.accrual_start <= c.accrual_end);

const Kind = z.enum(["storno", "nachzahlung"]);

/** Asiento rectificativo, siempre `proposed`. Concepto, unidad y documento se copian del original. */
export function buildCorrection(original: LedgerEntry, input: Record<string, unknown>) {
  if (original.status !== "confirmed" || original.parent_entry_id !== null) return null;
  const kind = Kind.safeParse(input.kind);
  const parsed = Correction.safeParse(input);
  if (!kind.success || !parsed.success) return null;
  const c = parsed.data;
  if (c.accrual_start < original.accrual_start || c.accrual_end > original.accrual_end) return null;
  const sign = kind.data === "storno" ? -1 : 1;
  // el saldo acumulado de todas las correcciones lo comprueba la base de datos al confirmar
  if (sign < 0 && c.quantity > original.quantity) return null;
  return {
    parent_entry_id: original.id,
    document_id: original.document_id,
    entry_type: original.entry_type,
    unit: original.unit,
    accrual_start: c.accrual_start,
    accrual_end: c.accrual_end,
    settlement_date: c.settlement_date,
    quantity: sign * c.quantity,
    amount_chf: c.amount_chf === null ? null : sign * c.amount_chf || 0,
    note: c.note,
    status: "proposed" as const,
  };
}

/** Cambios admitidos en una PROPUESTA. En una corrección se conservan signo, concepto y unidad. */
export function parseEdit(existing: LedgerEntry, input: Record<string, unknown>) {
  if (existing.status !== "proposed") return null;
  if (existing.parent_entry_id === null) return parseEntry(input);
  const entry = parseEntry({ ...input, entry_type: existing.entry_type, unit: existing.unit });
  if (!entry) return null;
  const sign = existing.quantity < 0 ? -1 : 1;
  return { ...entry, quantity: sign * entry.quantity, amount_chf: entry.amount_chf === null ? null : sign * entry.amount_chf || 0 };
}
