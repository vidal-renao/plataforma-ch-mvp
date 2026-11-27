/** EARS-DOC-002: valida lo que el humano envía tras revisar. Estado y dueño los decide el servidor. */
import { z } from "zod";
import { LedgerEntrySchema } from "@/domain/schemas";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const nullable = (v: unknown) => text(v) || null;
const numeric = (v: unknown) => (text(v) === "" ? Number.NaN : Number(text(v)));

const Metadata = z
  .object({
    employer_name: z.preprocess(text, z.string().min(1).max(200)),
    target_company: z.preprocess(nullable, z.string().max(200).nullable()),
    period_start: z.iso.date(),
    period_end: z.iso.date(),
  })
  .refine((d) => d.period_start <= d.period_end);

const Entry = z
  .object({
    entry_type: LedgerEntrySchema.shape.entry_type,
    accrual_start: z.iso.date(),
    accrual_end: z.iso.date(),
    settlement_date: z.iso.date(),
    // las correcciones (negativas) necesitan enlazar un original: no se crean desde esta pantalla
    quantity: z.preprocess(numeric, z.number().positive().max(1_000_000)),
    unit: LedgerEntrySchema.shape.unit,
    amount_chf: z.preprocess((v) => (text(v) === "" ? null : Number(text(v))), z.number().nonnegative().max(10_000_000).nullable()),
  })
  .refine((e) => e.accrual_start <= e.accrual_end)
  .refine((e) => (e.entry_type !== "normalstunden" || e.unit === "hours") && (e.entry_type !== "lohn_basis" || e.unit === "chf"));

export type ProposedEntry = z.infer<typeof Entry>;

export function parseEntry(input: Record<string, unknown>): ProposedEntry | null {
  const entry = Entry.safeParse(input);
  return entry.success ? entry.data : null;
}

export type Proposal = { metadata: z.infer<typeof Metadata>; entry: z.infer<typeof Entry> | null };

/** null = inválido: se rechaza todo, nunca se guarda a medias. */
export function parseProposal(input: Record<string, unknown>): Proposal | null {
  const metadata = Metadata.safeParse(input);
  if (!metadata.success) return null;
  if (!text(input.entry_type) && !text(input.quantity)) return { metadata: metadata.data, entry: null };
  const entry = Entry.safeParse(input);
  return entry.success ? { metadata: metadata.data, entry: entry.data } : null;
}
