import { buildGuidance } from "../guidance";
import type { DocumentRecord, LedgerEntry, PermitProfile } from "../schemas";

/** EARS-SEC-001: contenido del expediente, independiente del formato. Solo apuntes confirmados por la persona. */
export function buildDossierModel(input: {
  accepted: boolean;
  data: { documents: readonly DocumentRecord[]; entries: readonly LedgerEntry[]; permit: PermitProfile | null };
  onDate: string;
}) {
  if (!input.accepted) throw new Error("disclaimer not accepted");
  const { documents, entries } = input.data;
  const byId = new Map(documents.map((d) => [d.id, d]));
  const confirmed = entries
    .filter((e) => e.status === "confirmed")
    .sort(
      (a, b) =>
        a.accrual_start.localeCompare(b.accrual_start) ||
        a.settlement_date.localeCompare(b.settlement_date) ||
        a.created_at.localeCompare(b.created_at) ||
        a.id.localeCompare(b.id),
    );
  const chronology = confirmed.map((e) => {
    const source = byId.get(e.document_id);
    return {
      id: e.id,
      parent_entry_id: e.parent_entry_id,
      employer_name: source?.employer_name ?? "",
      entry_type: e.entry_type,
      accrual_start: e.accrual_start,
      accrual_end: e.accrual_end,
      settlement_date: e.settlement_date,
      recorded_at: e.created_at,
      quantity: e.quantity,
      unit: e.unit,
      verification_status: source?.verification_status ?? "pending",
    };
  });

  const letters = [...new Set(chronology.map((r) => r.employer_name))].sort().flatMap((employer_name) => {
    const rows = chronology.filter((r) => r.employer_name === employer_name);
    const from = rows.map((r) => r.accrual_start).sort()[0]!;
    const to = rows.map((r) => r.accrual_end).sort().at(-1)!;
    const covered = documents.some(
      (d) =>
        d.doc_type === "arbeitgeberbescheinigung" &&
        d.employer_name === employer_name &&
        d.verification_status !== "pending" &&
        d.verification_status !== "rejected" &&
        d.period_start <= from &&
        d.period_end >= to,
    );
    return covered || !employer_name ? [] : [{ employer_name, from, to }];
  });

  const guidance = buildGuidance(input.data, input.onDate);
  return {
    on_date: input.onDate,
    chronology,
    excluded_proposed: entries.length - confirmed.length,
    conclusions: guidance.interpretation,
    pending: guidance.pending_requirements,
    references: guidance.official.references,
    letters,
  };
}
export type DossierModel = ReturnType<typeof buildDossierModel>;
