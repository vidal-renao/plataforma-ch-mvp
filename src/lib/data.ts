import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DocumentSchema, LedgerEntrySchema, PermitProfileSchema } from "@/domain/schemas";

const columns = (schema: { shape: object }) => Object.keys(schema.shape).join(",");

/**
 * Datos del usuario autenticado. El filtro por `user_id` acompaña a RLS (defensa en profundidad).
 * Todo lo leído se valida con Zod antes de llegar al motor.
 */
export async function loadDataset(supabase: SupabaseClient, userId: string) {
  const select = async (table: string, fields: string) => {
    const { data, error } = await supabase.from(table).select(fields).eq("user_id", userId).order("id");
    if (error) throw new Error(`query failed: ${table}`);
    return data as unknown[];
  };
  const [documents, entries, permits] = await Promise.all([
    select("documents", columns(DocumentSchema)),
    select("ledger_entries", columns(LedgerEntrySchema)),
    select("permit_profiles", columns(PermitProfileSchema)),
  ]);
  return {
    documents: z.array(DocumentSchema).parse(documents),
    entries: z.array(LedgerEntrySchema).parse(entries),
    permit: permits.length ? PermitProfileSchema.parse(permits[0]) : null,
  };
}
export type Dataset = Awaited<ReturnType<typeof loadDataset>>;

/** Fecha de evento para la orientación: el último devengo, o hoy si aún no hay apuntes. */
export const eventDate = (data: Dataset) =>
  data.entries.map((e) => e.accrual_end).sort().at(-1) ?? new Date().toISOString().slice(0, 10);
