import type { LedgerEntry } from "../schemas";

export type NetQuantities = Partial<Record<LedgerEntry["entry_type"], Partial<Record<LedgerEntry["unit"], number>>>>;

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * EARS-FLT-003 / EARS-DOC-002: neto de asientos confirmados.
 * Una corrección cuyo original está presente pero sin confirmar no cuenta.
 * El original puede quedar fuera de la selección (filtro por periodo): la corrección sigue contando.
 */
export function netQuantities(entries: readonly LedgerEntry[]): NetQuantities {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const net: NetQuantities = {};
  for (const e of byId.values()) {
    if (e.status !== "confirmed") continue;
    const parent = e.parent_entry_id ? byId.get(e.parent_entry_id) : undefined;
    if (parent && parent.status !== "confirmed") continue;
    const units = (net[e.entry_type] ??= {});
    units[e.unit] = round((units[e.unit] ?? 0) + e.quantity);
  }
  return net;
}

/** Libro mayor append-only: devuelve un libro nuevo, nunca sobrescribe. */
export function appendEntry(ledger: readonly LedgerEntry[], entry: LedgerEntry): LedgerEntry[] {
  if (ledger.some((e) => e.id === entry.id)) throw new Error(`duplicate entry id: ${entry.id}`);
  if (entry.parent_entry_id !== null) {
    const parent = ledger.find((e) => e.id === entry.parent_entry_id);
    if (!parent) throw new Error(`parent not found: ${entry.parent_entry_id}`);
    if (parent.parent_entry_id !== null) throw new Error(`parent must be the original entry: ${entry.id}`);
    if (entry.accrual_start < parent.accrual_start || entry.accrual_end > parent.accrual_end) {
      throw new Error(`correction accrual outside original: ${entry.id}`);
    }
    if (parent.user_id !== entry.user_id || parent.entry_type !== entry.entry_type || parent.unit !== entry.unit) {
      throw new Error(`parent mismatch: ${entry.id}`);
    }
  }
  return [...ledger, entry];
}
