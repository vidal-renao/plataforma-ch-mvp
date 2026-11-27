/** T3.3 (EARS-FLT-003): Storno/Nachzahlung y edición de propuestas sin romper el libro append-only. */
import { describe, expect, it } from "vitest";
import { appendEntry, netQuantities } from "@/domain/ledger/net";
import { LedgerEntrySchema, type LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { buildCorrection, parseEdit } from "@/services/review/correction";

const original: LedgerEntry = { ...demo.entries[0]!, quantity: 160 };
const input = { kind: "storno", quantity: "8", amount_chf: "280", accrual_start: "2026-03-18", accrual_end: "2026-03-18", settlement_date: "2026-05-05", note: " Storno " };

describe("buildCorrection", () => {
  it("Storno: asiento negativo vinculado, propuesto; 160 - 8 = 152 y el original no cambia", () => {
    const before = structuredClone(original);
    const row = buildCorrection(original, input)!;
    expect(row).toEqual({
      parent_entry_id: original.id,
      document_id: original.document_id,
      entry_type: "normalstunden",
      unit: "hours",
      accrual_start: "2026-03-18",
      accrual_end: "2026-03-18",
      settlement_date: "2026-05-05",
      quantity: -8,
      amount_chf: -280,
      note: "Storno",
      status: "proposed",
    });
    const entry = LedgerEntrySchema.parse({ ...row, id: "c1", user_id: original.user_id, status: "confirmed", created_at: original.created_at });
    expect(netQuantities(appendEntry([original], entry)).normalstunden?.hours).toBe(152);
    expect(original).toEqual(before);
  });

  it("Nachzahlung: suma; sin importe ni nota quedan nulos", () => {
    expect(buildCorrection(original, { ...input, kind: "nachzahlung", amount_chf: "", note: "" })).toMatchObject({ quantity: 8, amount_chf: null, note: null });
  });

  it("concepto, unidad y documento salen del original, no del formulario", () => {
    const row = buildCorrection(original, { ...input, entry_type: "ferien", unit: "chf", document_id: "x", status: "confirmed" })!;
    expect(row).toMatchObject({ entry_type: "normalstunden", unit: "hours", document_id: original.document_id, status: "proposed" });
  });

  it.each([
    { quantity: "0" },
    { quantity: "-8" },
    { quantity: "161" },
    { quantity: "abc" },
    { kind: "borrar" },
    { accrual_start: "2026-02-28" },
    { accrual_end: "2026-04-01" },
    { settlement_date: "" },
  ])("rechaza %o", (over) => {
    expect(buildCorrection(original, { ...input, ...over })).toBeNull();
  });

  it("solo se corrige un original confirmado", () => {
    expect(buildCorrection({ ...original, status: "proposed" }, input)).toBeNull();
    expect(buildCorrection({ ...original, parent_entry_id: "otro" }, input)).toBeNull();
  });
});

describe("parseEdit", () => {
  const proposed: LedgerEntry = { ...original, status: "proposed" };
  const form = { entry_type: "krankentaggeld", unit: "days", quantity: "3", amount_chf: "", accrual_start: "2026-03-02", accrual_end: "2026-03-04", settlement_date: "2026-04-05" };

  it("edita una propuesta completa; el estado no se toca", () => {
    const update = parseEdit(proposed, { ...form, status: "confirmed" })!;
    expect(update).toMatchObject({ entry_type: "krankentaggeld", unit: "days", quantity: 3, amount_chf: null });
    expect(update).not.toHaveProperty("status");
  });

  it("un asiento confirmado no se edita", () => {
    expect(parseEdit(original, form)).toBeNull();
  });

  it("una corrección propuesta conserva signo, concepto y unidad", () => {
    const storno: LedgerEntry = { ...proposed, id: "c", parent_entry_id: original.id, quantity: -8, amount_chf: -280 };
    expect(parseEdit(storno, { ...form, quantity: "4", amount_chf: "140" })).toMatchObject({
      entry_type: "normalstunden",
      unit: "hours",
      quantity: -4,
      amount_chf: -140,
    });
  });
});
