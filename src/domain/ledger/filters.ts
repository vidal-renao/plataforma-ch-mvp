import { matchContracts, type DocumentLink } from "../rules/contract-gate";
import type { DocumentRecord, LedgerEntry, PermitProfile } from "../schemas";
import { filterByAccrualPeriod, type PeriodEntry } from "./period";

export const EMPTY_FILTERS = {
  employer: "",
  targetCompany: "",
  from: "",
  to: "",
  contractType: "",
  modality: "",
  verification: "",
  canton: "",
  permitType: "",
  /** "1" = repartir por días los apuntes que cruzan los límites del periodo. */
  prorate: "",
};
export type HistoryFilters = Record<keyof typeof EMPTY_FILTERS, string>;

export type HistoryRow = PeriodEntry & {
  employer_name: string;
  target_company: string | null;
  contract_type: DocumentRecord["contract_type"];
  /** Todos los tipos cruzados (misión y marco a la vez): el filtro acepta cualquiera. */
  contract_types: NonNullable<DocumentRecord["contract_type"]>[];
  modality: "temporal" | "indefinite" | null;
  verification_status: DocumentRecord["verification_status"] | null;
  canton: string | null;
};

/** EARS-FLT-001: todos los filtros activos se aplican a la vez (AND). */
export function filterHistory(
  data: {
    documents: readonly DocumentRecord[];
    entries: readonly LedgerEntry[];
    permit: PermitProfile | null;
    links?: readonly DocumentLink[];
  },
  filters: HistoryFilters,
): HistoryRow[] {
  // Limitación MVP: hay un único perfil de permiso sin historial, así que filtra todo o nada.
  if (filters.permitType && data.permit?.permit_type !== filters.permitType) return [];

  const documents = new Map(data.documents.map((d) => [d.id, d]));
  const dated = filterByAccrualPeriod(
    data.entries,
    { from: filters.from || "0000-01-01", to: filters.to || "9999-12-31" },
    { prorate: filters.prorate === "1" },
  );

  return dated
    .map((e): HistoryRow => {
      const source = documents.get(e.document_id);
      // un contrato se describe a sí mismo; el resto, con los contratos cruzados
      const contracts = !source ? [] : source.contract_type ? [source] : matchContracts(source, data.documents, data.links);
      const contractTypes = [...new Set(contracts.flatMap((c) => (c.contract_type ? [c.contract_type] : [])))];
      const contractType = contractTypes[0] ?? null;
      const targets = [...new Set(contracts.flatMap((c) => (c.target_company ? [c.target_company] : [])))];
      return {
        ...e,
        settled_outside_period: filters.from || filters.to ? e.settled_outside_period : false,
        employer_name: source?.employer_name ?? "",
        // heredada del contrato cruzado solo si es la única; la evidencia no se modifica
        target_company: source?.target_company ?? (targets.length === 1 ? targets[0]! : null),
        contract_type: contractType,
        contract_types: contractTypes,
        modality: contractType === null ? null : contractType === "unbefristet" ? "indefinite" : "temporal",
        verification_status: source?.verification_status ?? null,
        canton: source?.canton ?? null,
      };
    })
    .filter(
      (row) =>
        (!filters.employer || row.employer_name === filters.employer) &&
        (!filters.targetCompany || row.target_company === filters.targetCompany) &&
        (!filters.contractType || row.contract_types.some((c) => c === filters.contractType)) &&
        (!filters.modality || row.modality === filters.modality) &&
        (!filters.verification || row.verification_status === filters.verification) &&
        (!filters.canton || row.canton === filters.canton),
    );
}
