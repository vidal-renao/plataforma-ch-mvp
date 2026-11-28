"use server";

import { revalidatePath } from "next/cache";
import { apiSession, ownDocument } from "@/lib/api";
import { confirmOwnDocument } from "@/lib/confirm";
import { isContract } from "@/domain/rules/contract-gate";
import { LedgerEntrySchema, type DocumentRecord } from "@/domain/schemas";
import { planBulk } from "@/services/review/bulk";
import { buildCorrection, parseEdit } from "@/services/review/correction";
import { parseProposal } from "@/services/review/proposal";
import { z } from "zod";

export type ActionResult = { error: "" | "invalid" | "duplicate" | "failed" };
const ok: ActionResult = { error: "" };

async function context(documentId: string) {
  const session = await apiSession();
  if (!session) return null;
  const document = await ownDocument(session, documentId);
  return document ? { ...session, document } : null;
}

const refresh = () => revalidatePath("/[locale]", "layout");

/** Guarda metadatos (solo si el documento sigue pendiente) y crea el apunte como PROPUESTA. */
export async function saveProposal(documentId: string, form: FormData): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx) return { error: "failed" };
  const proposal = parseProposal(Object.fromEntries(form), { openEnded: ctx.document.open_ended });
  if (!proposal) return { error: "invalid" };
  const { supabase, user, document } = ctx;

  if (document.verification_status === "pending") {
    const { error } = await supabase.from("documents").update(proposal.metadata).eq("id", document.id);
    if (error) return { error: "failed" };
  }
  if (proposal.entry) {
    const { entry_type, accrual_start, accrual_end, quantity, unit } = proposal.entry;
    const same = await supabase
      .from("ledger_entries")
      .select("id")
      .match({ document_id: document.id, entry_type, accrual_start, accrual_end, quantity, unit })
      .limit(1);
    if (same.error) return { error: "failed" };
    if (same.data.length > 0) return { error: "duplicate" };
    const { error } = await supabase
      .from("ledger_entries")
      .insert({ ...proposal.entry, user_id: user.id, document_id: document.id, status: "proposed" });
    if (error) return { error: "failed" };
  }
  refresh();
  return ok;
}

async function ensureConfirmed(ctx: NonNullable<Awaited<ReturnType<typeof context>>>) {
  const status = ctx.document.verification_status;
  if (status === "pending" || status === "self_declared") await confirmOwnDocument(ctx.token, ctx.document.id);
}

export async function confirmDocumentAction(documentId: string): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx) return { error: "failed" };
  try {
    await ensureConfirmed(ctx);
  } catch {
    return { error: "failed" };
  }
  refresh();
  return ok;
}

/** Clic explícito del usuario: único camino de `proposed` a `confirmed`. */
export async function confirmEntry(documentId: string, entryId: string): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx || !z.uuid().safeParse(entryId).success) return { error: "failed" };
  try {
    await ensureConfirmed(ctx);
  } catch {
    return { error: "failed" };
  }
  const { data, error } = await ctx.supabase
    .from("ledger_entries")
    .update({ status: "confirmed" })
    .match({ id: entryId, document_id: ctx.document.id, status: "proposed" })
    .select("id");
  refresh();
  return error || data.length !== 1 ? { error: "failed" } : ok;
}

export async function discardEntry(documentId: string, entryId: string): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx || !z.uuid().safeParse(entryId).success) return { error: "failed" };
  const { error } = await ctx.supabase
    .from("ledger_entries")
    .delete()
    .match({ id: entryId, document_id: ctx.document.id, status: "proposed" });
  refresh();
  return error ? { error: "failed" } : ok;
}

const DetectedLines = z.array(z.record(z.string().max(40), z.string().max(300))).max(200);

/**
 * T3.9: clic explícito en "Guardar y confirmar todas las líneas válidas". Cada línea pasa la misma validación
 * que la revisión una a una; nace como propuesta y se confirma a continuación.
 */
export async function confirmAllLines(documentId: string, detected: unknown, form: FormData): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx) return { error: "failed" };
  const lines = DetectedLines.safeParse(detected);
  if (!lines.success) return { error: "invalid" };
  const { supabase, user, document } = ctx;

  if (document.verification_status === "pending") {
    const fields = Object.fromEntries(form);
    delete fields.entry_type;
    delete fields.quantity;
    const proposal = parseProposal(fields, { openEnded: document.open_ended });
    if (!proposal) return { error: "invalid" };
    const { error } = await supabase.from("documents").update(proposal.metadata).eq("id", document.id);
    if (error) return { error: "failed" };
  }
  try {
    await ensureConfirmed(ctx);
  } catch {
    return { error: "failed" };
  }

  const existing = await supabase
    .from("ledger_entries")
    .select(Object.keys(LedgerEntrySchema.shape).join(","))
    .match({ document_id: document.id, user_id: user.id });
  const entries = z.array(LedgerEntrySchema).safeParse(existing.data);
  if (existing.error || !entries.success) return { error: "failed" };
  const plan = planBulk(lines.data, entries.data);

  // una sola transacción: si otra pestaña cambió los apuntes entretanto, no se inserta ni confirma nada
  const { error } = await supabase.rpc("consolidate_entries", {
    p_document: document.id,
    p_seen: entries.data.map((e) => e.id),
    p_insert: plan.insert,
    p_confirm: plan.confirm,
  });
  refresh();
  return error ? { error: "failed" } : ok;
}

/** T3.1: vínculo manual. RLS y las FKs compuestas impiden enlazar documentos ajenos. */
export async function linkContract(documentId: string, contractId: string): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx || !z.uuid().safeParse(contractId).success) return { error: "failed" };
  const target = await ownDocument(ctx, contractId);
  if (!target || !isContract({ doc_type: target.doc_type as DocumentRecord["doc_type"] })) return { error: "failed" };
  const { error } = await ctx.supabase
    .from("document_links")
    .insert({ user_id: ctx.user.id, document_id: ctx.document.id, contract_document_id: target.id });
  refresh();
  return error && error.code !== "23505" ? { error: "failed" } : ok;
}

export async function unlinkContract(documentId: string, contractId: string): Promise<ActionResult> {
  const ctx = await context(documentId);
  if (!ctx || !z.uuid().safeParse(contractId).success) return { error: "failed" };
  const { error } = await ctx.supabase
    .from("document_links")
    .delete()
    .match({ document_id: ctx.document.id, contract_document_id: contractId });
  refresh();
  return error ? { error: "failed" } : ok;
}

/** El asiento del propio usuario, leído con su sesión (RLS) y validado. */
async function ownEntry(ctx: NonNullable<Awaited<ReturnType<typeof context>>>, entryId: string) {
  if (!z.uuid().safeParse(entryId).success) return null;
  const { data } = await ctx.supabase
    .from("ledger_entries")
    .select(Object.keys(LedgerEntrySchema.shape).join(","))
    .match({ id: entryId, document_id: ctx.document.id, user_id: ctx.user.id })
    .maybeSingle();
  const entry = LedgerEntrySchema.safeParse(data);
  return entry.success ? entry.data : null;
}

/** T3.3: solo cambia una PROPUESTA; el estado no es editable. */
export async function editEntry(documentId: string, entryId: string, form: FormData): Promise<ActionResult> {
  const ctx = await context(documentId);
  const entry = ctx && (await ownEntry(ctx, entryId));
  if (!ctx || !entry) return { error: "failed" };
  const update = parseEdit(entry, Object.fromEntries(form));
  if (!update) return { error: "invalid" };
  const { data, error } = await ctx.supabase
    .from("ledger_entries")
    .update(update)
    .match({ id: entry.id, document_id: ctx.document.id, status: "proposed" })
    .select("id");
  refresh();
  return error || data.length !== 1 ? { error: "failed" } : ok;
}

/** EARS-FLT-003: asiento rectificativo vinculado; nace propuesto y se confirma aparte. */
export async function createCorrection(documentId: string, originalId: string, form: FormData): Promise<ActionResult> {
  const ctx = await context(documentId);
  const original = ctx && (await ownEntry(ctx, originalId));
  if (!ctx || !original) return { error: "failed" };
  const correction = buildCorrection(original, Object.fromEntries(form));
  if (!correction) return { error: "invalid" };
  const { parent_entry_id, quantity, accrual_start, accrual_end, settlement_date } = correction;
  const same = await ctx.supabase
    .from("ledger_entries")
    .select("id")
    .match({ parent_entry_id, quantity, accrual_start, accrual_end, settlement_date })
    .limit(1);
  if (same.error) return { error: "failed" };
  if (same.data.length > 0) return { error: "duplicate" };
  const { error } = await ctx.supabase.from("ledger_entries").insert({ ...correction, user_id: ctx.user.id });
  refresh();
  return error ? { error: "failed" } : ok;
}

