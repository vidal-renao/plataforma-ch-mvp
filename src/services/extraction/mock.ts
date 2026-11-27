/** Proveedor determinista para desarrollo y tests: NO lee el documento. */
import type { DocumentExtractor, ExtractedField } from "./types";

const at = (field_name: ExtractedField["field_name"], value: ExtractedField["value"], row: number, confidence: number): ExtractedField => ({
  field_name,
  value,
  confidence,
  page: 1,
  bounding_box: { x: 0.1, y: Number((0.08 + row * 0.07).toFixed(2)), w: 0.4, h: 0.04 },
});

const HEADER = [
  at("employer_name", "Temporär AG Basel", 0, 0.97),
  at("period_start", "2026-03-01", 1, 0.93),
  at("period_end", "2026-03-31", 2, 0.93),
];
const PAYSLIP = [
  at("entry_type", "normalstunden", 3, 0.88),
  at("accrual_start", "2026-03-01", 4, 0.82),
  at("accrual_end", "2026-03-20", 5, 0.82),
  at("settlement_date", "2026-04-05", 6, 0.9),
  at("quantity", 120, 7, 0.76),
  at("unit", "hours", 8, 0.95),
  at("amount_chf", 4200, 9, 0.55),
];

export const mockExtractor: DocumentExtractor = {
  provider: "mock",
  external: false,
  extract: async ({ docType }) => ({ fields: docType === "lohnabrechnung" ? [...HEADER, ...PAYSLIP] : HEADER }),
};
