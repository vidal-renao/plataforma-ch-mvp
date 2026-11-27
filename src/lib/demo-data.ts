/** Datos anónimos de demostración (derivados de tests/fixtures/rav-temporal-basel.json). Sin datos reales. */
import {
  DocumentSchema,
  LedgerEntrySchema,
  PermitProfileSchema,
  type DocumentRecord,
  type LedgerEntry,
} from "@/domain/schemas";

const USER = "00000000-0000-4000-8000-00000000000a";
const CREATED = "2026-04-06T08:00:00Z";

type Doc = Pick<DocumentRecord, "id" | "doc_type" | "employer_name" | "canton" | "period_start" | "period_end"> &
  Partial<DocumentRecord>;

const doc = (d: Doc) =>
  DocumentSchema.parse({
    user_id: USER,
    source_type: "pdf",
    storage_path: `${USER}/${d.id}.pdf`,
    target_company: null,
    contract_type: null,
    verification_status: "officially_verified",
    created_at: CREATED,
    ...d,
  });

type Entry = Pick<LedgerEntry, "id" | "document_id" | "entry_type" | "accrual_start" | "accrual_end" | "settlement_date" | "quantity"> &
  Partial<LedgerEntry>;

const entry = (e: Entry) =>
  LedgerEntrySchema.parse({
    user_id: USER,
    parent_entry_id: null,
    unit: "hours",
    amount_chf: null,
    status: "confirmed",
    created_at: CREATED,
    ...e,
  });

const temp = { employer_name: "Temporär AG Basel", canton: "BS" };
const direct = { employer_name: "Direkt Handels GmbH", canton: "BL" };

export const demo = {
  documents: [
    doc({ ...temp, id: "doc-001", doc_type: "rahmenvertrag", contract_type: "rahmenvertrag", period_start: "2026-01-01", period_end: "2026-12-31" }),
    doc({ ...temp, id: "doc-002", doc_type: "lohnabrechnung", target_company: "Pharma Logistik BS", contract_document_id: "doc-001", period_start: "2026-03-01", period_end: "2026-03-31" }),
    doc({ ...direct, id: "doc-003", doc_type: "unbefristet", contract_type: "unbefristet", period_start: "2026-02-01", period_end: "2026-02-28" }),
    doc({ ...direct, id: "doc-004", doc_type: "lohnabrechnung", contract_document_id: "doc-003", verification_status: "pending", period_start: "2026-02-01", period_end: "2026-02-28" }),
  ],
  entries: [
    entry({ id: "ent-001", document_id: "doc-002", entry_type: "normalstunden", accrual_start: "2026-03-01", accrual_end: "2026-03-20", settlement_date: "2026-04-05", quantity: 120, amount_chf: 4200 }),
    entry({ id: "ent-002", document_id: "doc-002", entry_type: "krankentaggeld", accrual_start: "2026-03-21", accrual_end: "2026-03-31", settlement_date: "2026-04-05", quantity: 40, amount_chf: 1120 }),
    entry({ id: "ent-003", document_id: "doc-002", parent_entry_id: "ent-001", entry_type: "normalstunden", accrual_start: "2026-03-18", accrual_end: "2026-03-18", settlement_date: "2026-05-05", quantity: -8, amount_chf: -280, note: "Storno" }),
    entry({ id: "ent-004", document_id: "doc-004", entry_type: "normalstunden", accrual_start: "2026-02-02", accrual_end: "2026-02-13", settlement_date: "2026-02-25", quantity: 80 }),
    entry({ id: "ent-005", document_id: "doc-004", entry_type: "normalstunden", accrual_start: "2026-02-16", accrual_end: "2026-02-17", settlement_date: "2026-02-25", quantity: 10, status: "proposed" }),
  ],
  permit: PermitProfileSchema.parse({
    id: "permit-001",
    user_id: USER,
    permit_type: "B",
    nationality_group: "EU_EFTA",
    valid_until: "2028-06-30",
    canton: "BS",
    work_authorized: true,
    back_side_verified: true,
  }),
};

export type Dataset = typeof demo;
