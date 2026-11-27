import { describe, expect, it } from "vitest";
import { appendEntry, netQuantities } from "@/domain/ledger/net";
import { LedgerEntrySchema, type LedgerEntry } from "@/domain/schemas";
import { ledgerRows, rav } from "../fixtures/map";

const entries = ledgerRows.map((e) => LedgerEntrySchema.parse(e));
const [original, , storno] = entries as [LedgerEntry, LedgerEntry, LedgerEntry];

describe("EARS-FLT-003 — Storno / Nachzahlung append-only", () => {
  it("neto de marzo según el fixture, con ambos asientos visibles", () => {
    expect(netQuantities(entries).normalstunden?.hours).toBe(rav.expected_assertions.march_net_normalstunden);
    expect(entries.filter((e) => e.entry_type === "normalstunden")).toHaveLength(2);
  });

  it("160h - 8h = 152h", () => {
    const ledger = [
      { ...original, quantity: 160 },
      { ...storno, quantity: -8 },
    ];
    expect(netQuantities(ledger).normalstunden?.hours).toBe(152);
  });

  it("no suma propuestas ni correcciones de un original no confirmado (EARS-DOC-002)", () => {
    const proposed = { ...original, id: "p", status: "proposed" as const, quantity: 99 };
    expect(netQuantities([...entries, proposed]).normalstunden?.hours).toBe(112);
    expect(netQuantities([{ ...original, status: "proposed" }, storno]).normalstunden).toBeUndefined();
  });

  it("añade sin mutar y rechaza sobrescrituras o enlaces inválidos", () => {
    const base = Object.freeze([original]);
    expect(appendEntry(base, storno)).toHaveLength(2);
    expect(base).toHaveLength(1);
    expect(() => appendEntry(base, original)).toThrow(/duplicate/);
    expect(() => appendEntry(base, { ...storno, parent_entry_id: "nope" })).toThrow(/parent/);
    expect(() => appendEntry(base, { ...storno, entry_type: "ferien" })).toThrow(/mismatch/);
    expect(() => appendEntry(base, { ...storno, user_id: "00000000-0000-4000-8000-00000000000b" })).toThrow(/mismatch/);
  });
});
