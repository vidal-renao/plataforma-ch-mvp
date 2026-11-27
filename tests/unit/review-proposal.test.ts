import { describe, expect, it } from "vitest";
import { parseProposal } from "@/services/review/proposal";

const header = { employer_name: "AG", target_company: "", period_start: "2026-03-01", period_end: "2026-03-31" };
const entry = {
  entry_type: "normalstunden",
  accrual_start: "2026-03-01",
  accrual_end: "2026-03-20",
  settlement_date: "2026-04-05",
  quantity: "120",
  unit: "hours",
  amount_chf: "",
};

describe("EARS-DOC-002 — propuesta editada por el humano", () => {
  it("separa metadatos y apunte; los números llegan como números", () => {
    expect(parseProposal({ ...header, ...entry })).toEqual({
      metadata: { ...header, target_company: null },
      entry: { ...entry, quantity: 120, amount_chf: null },
    });
  });

  it("sin cantidad ni tipo no hay apunte", () => {
    const empty = Object.fromEntries(Object.keys(entry).map((k) => [k, ""]));
    expect(parseProposal({ ...header, ...empty })?.entry).toBeNull();
    expect(parseProposal(header)?.entry).toBeNull();
  });

  it.each([
    { quantity: "" },
    { quantity: "doce" },
    { quantity: "-8" },
    { quantity: "0" },
    { unit: "chf" },
    { accrual_end: "2026-02-01" },
    { settlement_date: "05.04.2026" },
    { entry_type: "alv" },
    { period_end: "2026-01-01" },
    { employer_name: "" },
  ])("apunte o metadatos inválidos se rechazan enteros: %o", (over) => {
    expect(parseProposal({ ...header, ...entry, ...over })).toBeNull();
  });

  it("el cliente no puede fijar el estado ni el dueño", () => {
    const r = parseProposal({ ...header, ...entry, status: "confirmed", user_id: "x" });
    expect(r?.entry).not.toHaveProperty("status");
    expect(r?.entry).not.toHaveProperty("user_id");
  });
});
