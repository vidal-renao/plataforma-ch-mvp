import type { HistoryRow } from "../ledger/filters";

const COLUMNS = [
  "id",
  "parent_entry_id",
  "employer_name",
  "entry_type",
  "accrual_start",
  "accrual_end",
  "settlement_date",
  "quantity",
  "unit",
  "status",
  "verification_status",
] as const;

/** Entrecomilla y neutraliza inyección de fórmulas (los números negativos se conservan). */
function cell(value: unknown): string {
  if (typeof value === "number") return String(value);
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** EARS-SEC-001: borrador CSV (Excel). Sin aceptación expresa del aviso no se genera nada. */
export function buildDossierCsv(input: {
  accepted: boolean;
  rows: readonly HistoryRow[];
  pending: readonly string[];
  disclaimer: string;
  draftLabel: string;
}): string {
  if (!input.accepted) throw new Error("disclaimer not accepted");
  const lines = [
    [input.draftLabel],
    [input.disclaimer],
    [],
    [...COLUMNS],
    ...input.rows.map((row) => COLUMNS.map((c) => row[c])),
    [],
    ["PENDIENTE_VERIFICACION"],
    ...input.pending.map((p) => [p]),
  ];
  return lines.map((line) => line.map(cell).join(",")).join("\r\n");
}
