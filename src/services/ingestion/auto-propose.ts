/**
 * T3.2: convierte las líneas detectadas en PROPUESTAS (nunca confirmadas), con la misma validación que la
 * revisión manual. Una línea incompleta no se guarda: se completa a mano en el visor.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseEntry, type ProposedEntry } from "../review/proposal";
import type { ExtractionResult } from "../extraction/types";

export function proposalsFrom(result: ExtractionResult): ProposedEntry[] {
  const unique = new Map<string, ProposedEntry>();
  for (const line of result.lines ?? []) {
    const entry = parseEntry(Object.fromEntries(line.fields.map((f) => [f.field_name, f.value === null ? "" : String(f.value)])));
    if (!entry) continue;
    const { entry_type, accrual_start, accrual_end, quantity, unit, amount_chf } = entry;
    unique.set([entry_type, accrual_start, accrual_end, quantity, unit, amount_chf].join("|"), entry);
  }
  return [...unique.values()];
}

/** Con la sesión del usuario: RLS aplica y la base de datos solo admite `proposed`. Devuelve cuántas creó. */
export async function insertProposals(
  supabase: SupabaseClient,
  userId: string,
  documentId: string,
  entries: readonly ProposedEntry[],
): Promise<number> {
  if (entries.length === 0) return 0;
  const { error } = await supabase
    .from("ledger_entries")
    .insert(entries.map((e) => ({ ...e, user_id: userId, document_id: documentId, status: "proposed" })));
  return error ? 0 : entries.length;
}
