/**
 * T3.9: qué hace "Guardar y confirmar todas las líneas válidas". Lo ya registrado (aunque la persona lo haya
 * editado) nunca se vuelve a crear desde la lectura, y las correcciones se confirman siempre una a una.
 */
import type { LedgerEntry } from "@/domain/schemas";
import { parseEntry, type ProposedEntry } from "./proposal";

const key = (e: Pick<LedgerEntry, "entry_type" | "accrual_start" | "accrual_end" | "quantity" | "unit">) =>
  [e.entry_type, e.accrual_start, e.accrual_end, e.quantity, e.unit].join("|");

export function planBulk(
  detected: readonly Record<string, unknown>[],
  existing: readonly LedgerEntry[],
): { insert: ProposedEntry[]; confirm: string[] } {
  const originals = existing.filter((e) => e.parent_entry_id === null);
  let missing = detected.flatMap((line) => parseEntry(line) ?? []);
  const unmatched = originals.filter((entry) => {
    const at = missing.findIndex((line) => key(line) === key(entry));
    if (at < 0) return true;
    missing = missing.filter((_, i) => i !== at);
    return false;
  });
  // una propuesta editada ocupa el lugar de una línea leída del mismo concepto
  for (const entry of unmatched) {
    const at = missing.findIndex((line) => line.entry_type === entry.entry_type);
    if (at >= 0) missing = missing.filter((_, i) => i !== at);
  }
  return { insert: missing, confirm: originals.filter((e) => e.status === "proposed").map((e) => e.id) };
}
