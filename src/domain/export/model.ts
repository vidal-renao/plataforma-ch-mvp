import { buildGuidance } from "../guidance";
import { employerKey, type DocumentLink } from "../rules/contract-gate";
import type { DocumentRecord, LedgerEntry, PermitProfile } from "../schemas";

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/** EARS-LEG-001: neto por concepto y unidad; nunca se suman categorías distintas. */
function totalsOf(rows: readonly { entry_type: LedgerEntry["entry_type"]; unit: LedgerEntry["unit"]; quantity: number; amount_chf: number | null }[]) {
  const totals = new Map<string, { entry_type: LedgerEntry["entry_type"]; unit: LedgerEntry["unit"]; quantity: number; amount_chf: number | null }>();
  for (const { entry_type, unit, quantity, amount_chf } of rows) {
    const key = `${entry_type}|${unit}`;
    const total = totals.get(key) ?? { entry_type, unit, quantity: 0, amount_chf: null };
    total.quantity = round(total.quantity + quantity);
    if (amount_chf !== null) total.amount_chf = round((total.amount_chf ?? 0) + amount_chf);
    totals.set(key, total);
  }
  return [...totals.values()].sort((a, b) => a.entry_type.localeCompare(b.entry_type) || a.unit.localeCompare(b.unit));
}

/** EARS-SEC-001: contenido del expediente, independiente del formato. Solo apuntes confirmados por la persona. */
export function buildDossierModel(input: {
  accepted: boolean;
  data: {
    documents: readonly DocumentRecord[];
    entries: readonly LedgerEntry[];
    permit: PermitProfile | null;
    links?: readonly DocumentLink[];
  };
  onDate: string;
  /** Fecha de las cartas; no es la fecha de evento de la orientación. */
  today?: string;
}) {
  if (!input.accepted) throw new Error("disclaimer not accepted");
  const { documents, entries, permit } = input.data;
  const byId = new Map(documents.map((d) => [d.id, d]));
  // el mismo empleador con otra grafía es uno: manda la primera
  const spellings = new Map<string, string>();
  for (const d of documents) {
    const key = employerKey(d.employer_name)!;
    if (!spellings.has(key)) spellings.set(key, d.employer_name);
  }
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
      employer_name: source ? spellings.get(employerKey(source.employer_name)!)! : "",
      entry_type: e.entry_type,
      accrual_start: e.accrual_start,
      accrual_end: e.accrual_end,
      settlement_date: e.settlement_date,
      recorded_at: e.created_at,
      quantity: e.quantity,
      unit: e.unit,
      amount_chf: e.amount_chf,
      verification_status: source?.verification_status ?? "pending",
    };
  });

  const ofEmployer = (name: string) => documents.filter((d) => employerKey(d.employer_name) === employerKey(name));
  /** La dirección impresa en el documento más reciente de ese empleador. */
  const addressOf = (name: string) =>
    ofEmployer(name)
      .filter((d) => d.employer_address && d.verification_status !== "rejected")
      .sort((a, b) => b.period_start.localeCompare(a.period_start) || a.id.localeCompare(b.id))[0]?.employer_address ?? undefined;

  const employers = [...new Set(chronology.map((r) => r.employer_name))].sort().map((employer_name) => {
    const rows = chronology.filter((r) => r.employer_name === employer_name);
    return { employer_name, employer_address: addressOf(employer_name), rows, totals: totalsOf(rows) };
  });

  const letters = employers.flatMap(({ employer_name, employer_address, rows }) => {
    const from = rows.map((r) => r.accrual_start).sort()[0]!;
    const to = rows.map((r) => r.accrual_end).sort().at(-1)!;
    const covered = ofEmployer(employer_name).some(
      (d) =>
        d.doc_type === "arbeitgeberbescheinigung" &&
        d.verification_status !== "pending" &&
        d.verification_status !== "rejected" &&
        d.period_start <= from &&
        (d.period_end ?? "") >= to,
    );
    return covered || !employer_name ? [] : [{ employer_name, employer_address, from, to }];
  });

  const guidance = buildGuidance(input.data, input.onDate);
  return {
    on_date: input.onDate,
    today: input.today ?? input.onDate,
    applicant: {
      name: permit?.applicant_name ?? null,
      address: permit?.address_line ?? null,
      postal_code: permit?.postal_code ?? null,
      city: permit?.city ?? null,
    },
    chronology,
    employers,
    excluded_proposed: entries.length - confirmed.length,
    conclusions: guidance.interpretation,
    pending: guidance.pending_requirements,
    references: guidance.official.references,
    letters,
  };
}
export type DossierModel = ReturnType<typeof buildDossierModel>;
