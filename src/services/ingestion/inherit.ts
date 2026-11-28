/**
 * T3.8: empresa de destino y referencia de misión del contrato confirmado del mismo empleador. Solo rellena
 * huecos y solo cuando no hay duda; lo escrito por la persona manda.
 */
import { matchContracts, type DocumentLink } from "@/domain/rules/contract-gate";
import type { DocumentRecord } from "@/domain/schemas";

interface Upload {
  doc_type: DocumentRecord["doc_type"];
  employer_name: string;
  period_start: string;
  period_end: string | null;
  target_company: string | null;
  mission_reference?: string | null;
  contract_document_id?: string | null;
}

const only = (values: (string | null | undefined)[]) => {
  const distinct = [...new Set(values.filter((v): v is string => !!v))];
  return distinct.length === 1 ? distinct[0]! : null;
};

export function inheritFromContracts(
  upload: Upload,
  documents: readonly DocumentRecord[],
  links: readonly DocumentLink[] = [],
): { target_company: string | null; mission_reference: string | null } {
  const own = { target_company: upload.target_company, mission_reference: upload.mission_reference ?? null };
  const isContractUpload = ["rahmenvertrag", "einsatzvertrag", "unbefristet", "arbeitsvertrag"].includes(upload.doc_type);
  if (isContractUpload) return own;
  const chosen = documents.find((d) => d.id === upload.contract_document_id);
  // documento aún sin registrar: se cruza como si ya existiera
  const source = { ...upload, id: "", contract_document_id: null } as unknown as DocumentRecord;
  const contracts = chosen ? [chosen] : matchContracts(source, documents, links);
  return {
    target_company: own.target_company ?? only(contracts.map((c) => c.target_company)),
    mission_reference: own.mission_reference ?? only(contracts.map((c) => c.mission_reference)),
  };
}
