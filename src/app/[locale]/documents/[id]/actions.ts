"use server";

import { revalidatePath } from "next/cache";
import { apiSession, ownDocument } from "@/lib/api";
import { confirmOwnDocument } from "@/lib/confirm";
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
  const proposal = parseProposal(Object.fromEntries(form));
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
