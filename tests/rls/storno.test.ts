/** T3.3 (EARS-FLT-003, SEC-002): con JWT reales, el Storno no rompe la inmutabilidad ni cruza usuarios. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { call, serviceKey, signUp, type Session } from "./local";

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json", Prefer: "return=representation" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

describe("EARS-FLT-003 — Storno sobre el libro append-only", () => {
  let a: Session;
  let b: Session;
  const documentId = randomUUID();
  const original = randomUUID();
  const entry = (user: Session, document_id: string, over: Record<string, unknown>) => ({
    id: randomUUID(),
    user_id: user.id,
    document_id,
    entry_type: "normalstunden",
    unit: "hours",
    accrual_start: "2026-03-01",
    accrual_end: "2026-03-20",
    settlement_date: "2026-04-05",
    quantity: 160,
    ...over,
  });
  const document = (user: Session, id: string) => ({
    id,
    user_id: user.id,
    source_type: "pdf",
    storage_path: `${user.id}/${id}.pdf`,
    doc_type: "lohnabrechnung",
    employer_name: "Test AG",
    canton: "BS",
    period_start: "2026-03-01",
    period_end: "2026-03-31",
  });
  const insert = (user: Session, table: string, row: unknown) => call(`/rest/v1/${table}`, table === "documents" ? serviceKey : user.token, json("POST", row));
  const patch = (user: Session, id: string, body: unknown) => call(`/rest/v1/ledger_entries?id=eq.${id}`, user.token, json("PATCH", body));
  const read = async (id: string) =>
    ((await (await call(`/rest/v1/ledger_entries?id=eq.${id}`, a.token)).json()) as { quantity: number; status: string }[])[0];

  beforeAll(async () => {
    a = await signUp();
    b = await signUp();
    expect((await insert(a, "documents", document(a, documentId))).status).toBe(201);
    expect((await call(`/rest/v1/documents?id=eq.${documentId}`, a.token, json("PATCH", { verification_status: "self_declared" }))).ok).toBe(true);
    expect((await insert(a, "ledger_entries", entry(a, documentId, { id: original }))).status).toBe(201);
    expect((await patch(a, original, { status: "confirmed" })).ok).toBe(true);
  });

  it("el original confirmado no se edita ni se borra", async () => {
    expect((await patch(a, original, { quantity: 1 })).ok).toBe(false);
    expect((await call(`/rest/v1/ledger_entries?id=eq.${original}`, a.token, json("DELETE"))).ok).toBe(false);
    expect(await read(original)).toMatchObject({ quantity: 160, status: "confirmed" });
  });

  it("otro usuario no puede colgar un Storno ni editar el asiento", async () => {
    const own = randomUUID();
    expect((await insert(b, "documents", document(b, own))).status).toBe(201);
    expect((await insert(b, "ledger_entries", entry(b, own, { parent_entry_id: original, quantity: -8 }))).ok).toBe(false);
    expect((await insert(b, "ledger_entries", entry(b, documentId, { parent_entry_id: original, quantity: -8 }))).ok).toBe(false);
    expect((await insert(b, "ledger_entries", entry(a, documentId, { parent_entry_id: original, quantity: -8 }))).ok).toBe(false);
    expect(await (await patch(b, original, { note: "x" })).json()).toEqual([]);
  });

  it("el Storno nace propuesto y una sobrecorrección se rechaza al confirmar", async () => {
    expect((await insert(a, "ledger_entries", entry(a, documentId, { parent_entry_id: original, quantity: -8, status: "confirmed" }))).ok).toBe(false);
    const first = randomUUID();
    const excess = randomUUID();
    expect((await insert(a, "ledger_entries", entry(a, documentId, { id: first, parent_entry_id: original, quantity: -100 }))).status).toBe(201);
    expect((await insert(a, "ledger_entries", entry(a, documentId, { id: excess, parent_entry_id: original, quantity: -100 }))).status).toBe(201);
    expect((await patch(a, first, { status: "confirmed" })).ok).toBe(true);
    expect((await patch(a, excess, { status: "confirmed" })).ok).toBe(false);
    expect(await read(excess)).toMatchObject({ status: "proposed" });
  });
});
