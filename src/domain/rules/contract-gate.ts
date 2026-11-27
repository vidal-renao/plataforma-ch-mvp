import type { DocumentRecord, LedgerEntry, RuleConclusion } from "../schemas";
import { conclude } from "./registry";

const REQUIRED = ["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung"] as const;
/** `lohnabrechnung` representa el documento de origen de los apuntes. */
export type RequiredDocument = (typeof REQUIRED)[number] | "lohnabrechnung";

/** 0 = no hay documento; 1 = autodeclarado; 2 = respaldado por archivo; 3 = verificado oficialmente. */
const LEVEL: Record<DocumentRecord["verification_status"], number> = {
  pending: 0,
  rejected: 0,
  self_declared: 1,
  document_backed: 2,
  officially_verified: 3,
};

export interface AlvEvidenceResult {
  /** Documentos que no constan (o están pendientes o rechazados). */
  missing_documents: RequiredDocument[];
  /** Documentos que constan solo como autodeclarados: falta adjuntar el archivo. */
  needs_proof: RequiredDocument[];
  conclusion: RuleConclusion;
}

/**
 * EARS-LEG-002: cada apunte confirmado necesita, del mismo empleador, un documento de cada tipo
 * requerido que cubra todo su devengo. Manda el eslabón más débil. Nunca adjudica derecho a prestación.
 */
export function evaluateAlvEvidence(input: {
  documents: readonly DocumentRecord[];
  entries: readonly LedgerEntry[];
}): AlvEvidenceResult {
  const byId = new Map(input.documents.map((d) => [d.id, d]));
  const confirmed = input.entries.filter((e) => e.status === "confirmed");
  const best = (levels: number[]) => Math.max(0, ...levels);

  const levels: [RequiredDocument, number][] = REQUIRED.map((type) => {
    const proofs = input.documents.filter((d) => d.doc_type === type);
    if (confirmed.length === 0) return [type, best(proofs.map((d) => LEVEL[d.verification_status]))];
    return [
      type,
      Math.min(
        ...confirmed.map((e) =>
          best(
            proofs
              .filter(
                (d) =>
                  d.employer_name === byId.get(e.document_id)?.employer_name &&
                  d.period_start <= e.accrual_start &&
                  d.period_end >= e.accrual_end,
              )
              .map((d) => LEVEL[d.verification_status]),
          ),
        ),
      ),
    ];
  });
  if (confirmed.length > 0) {
    const sources = confirmed.map((e) => byId.get(e.document_id));
    levels.push(["lohnabrechnung", Math.min(...sources.map((d) => (d ? LEVEL[d.verification_status] : 0)))]);
  }

  const missing = levels.filter(([, l]) => l === 0).map(([t]) => t);
  const needsProof = levels.filter(([, l]) => l === 1).map(([t]) => t);
  const weakest = confirmed.length === 0 ? 0 : Math.min(...levels.map(([, l]) => l));

  const outcome =
    weakest === 3
      ? ({ status: "ORIENTACION", message_key: "alv.evidence_complete_authority_decides", evidence_status: "DOCUMENTADO" } as const)
      : weakest === 2
        ? ({
            status: "ORIENTACION_CONDICIONADA",
            message_key: "alv.evidence_document_backed_pending_official",
            evidence_status: "RESPALDADO_SIN_VERIFICAR",
          } as const)
        : ({
            status: "PENDIENTE_VERIFICACION",
            message_key: "alv.evidence_missing",
            evidence_status: missing.length >= REQUIRED.length ? "FALTANTE" : "PARCIAL",
          } as const);

  const { conclusion } = conclude(
    "alv.evidence",
    confirmed.flatMap((e) => [e.accrual_start, e.accrual_end]),
    { ...outcome, assumptions: ["assumption.temporary_work_personalverleih", "assumption.weakest_evidence_level"] },
  );
  return { missing_documents: missing, needs_proof: needsProof, conclusion };
}
