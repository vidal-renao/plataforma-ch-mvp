import { loadFixture } from "./load";

/** Completa el fixture anónimo con los campos que en producción pone la ingesta. */
export interface RavFixture {
  user_profile: Record<string, unknown>;
  documents: Record<string, unknown>[];
  ledger_entries: Record<string, unknown>[];
  expected_assertions: {
    march_net_normalstunden: number;
    march_krankentaggeld_hours: number;
    missing_critical_docs: string[];
    expected_alv_status: string;
  };
}

export const rav = loadFixture<RavFixture>();

export const USER_A = "00000000-0000-4000-8000-00000000000a";
export const CREATED_AT = "2026-04-06T08:00:00Z";

export const documentRows = rav.documents.map((d) => ({
  ...d,
  // El fixture canónico usa "verified": equivale al nivel máximo del modelo de 3 niveles.
  verification_status: d.verification_status === "verified" ? "officially_verified" : d.verification_status,
  user_id: USER_A,
  source_type: "pdf",
  storage_path: `${USER_A}/${d.id}.pdf`,
  target_company: d.target_company ?? null,
  contract_type: d.doc_type === "rahmenvertrag" ? "rahmenvertrag" : null,
  canton: "BS",
  created_at: CREATED_AT,
}));

export const ledgerRows = rav.ledger_entries.map((e) => ({
  ...e,
  user_id: USER_A,
  created_at: CREATED_AT,
}));
