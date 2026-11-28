/** T3.9 (EARS-DOC-002, FLT-003): consolidar de una vez todas las líneas válidas, sin duplicar apuntes. */
import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { planBulk } from "@/services/review/bulk";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const line = (quantity: string, over: Record<string, string> = {}) => ({
  entry_type: "normalstunden",
  accrual_start: "2025-09-08",
  accrual_end: "2025-09-14",
  settlement_date: "2025-10-07",
  quantity,
  unit: "hours",
  amount_chf: "",
  ...over,
});
const stored = (id: string, quantity: number, over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  ...demo.entries[0]!,
  id,
  parent_entry_id: null,
  entry_type: "normalstunden",
  accrual_start: "2025-09-08",
  accrual_end: "2025-09-14",
  settlement_date: "2025-10-07",
  quantity,
  unit: "hours",
  amount_chf: null,
  status: "proposed",
  ...over,
});

describe("planBulk", () => {
  it("inserta solo lo válido que falta y confirma las propuestas existentes", () => {
    const plan = planBulk([line("8"), line("40"), line("", {}), line("1", { settlement_date: "" })], [stored("a", 7)]);
    expect(plan.insert.map((e) => e.quantity)).toEqual([40]);
    expect(plan.confirm).toEqual(["a"]);
  });

  it("una propuesta editada a mano no se vuelve a crear desde la lectura", () => {
    expect(planBulk([line("8")], [stored("a", 7)]).insert).toEqual([]);
  });

  it("lo ya confirmado no se duplica ni se reconfirma", () => {
    expect(planBulk([line("8")], [stored("a", 8, { status: "confirmed" })])).toEqual({ insert: [], confirm: [] });
  });

  it("las correcciones se confirman a mano", () => {
    const plan = planBulk([], [stored("s", -1, { parent_entry_id: "a" })]);
    expect(plan.confirm).toEqual([]);
  });

  it("botón en DE/EN/ES", () => {
    for (const m of [de, en, es]) expect(m.review.confirm_all).toContain("{count}");
    expect(es.review.confirm_all).toContain("Guardar y confirmar todas las líneas válidas");
  });
});
