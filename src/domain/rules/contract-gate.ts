import type { DocumentRecord, LedgerEntry, RuleConclusion } from "../schemas";
import { conclude } from "./registry";

/** Orden estable de los requisitos en la salida. */
const ORDER = ["rahmenvertrag", "einsatzvertrag", "arbeitsvertrag", "arbeitgeberbescheinigung"] as const;
type Requirement = (typeof ORDER)[number];
/** `lohnabrechnung` representa el documento de origen de los apuntes. */
export type RequiredDocument = Requirement | "lohnabrechnung";

type Modality = "temporary" | "direct" | "mixed" | "unknown";

/** Sin prueba positiva de contrato directo se exige siempre el juego de empleo temporal. */
const REQUIRED: Record<Modality, readonly Requirement[]> = {
  temporary: ["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung"],
  unknown: ["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung"],
  direct: ["arbeitsvertrag", "arbeitgeberbescheinigung"],
  mixed: ORDER,
};

const ASSUMPTIONS: Record<Modality, string[]> = {
  temporary: ["assumption.temporary_work_personalverleih"],
  direct: ["assumption.direct_employment"],
  mixed: ["assumption.temporary_work_personalverleih", "assumption.direct_employment"],
  unknown: ["assumption.employment_type_unknown"],
};

/** 0 = no hay documento; 1 = autodeclarado; 2 = respaldado por archivo; 3 = verificado oficialmente. */
const LEVEL: Record<DocumentRecord["verification_status"], number> = {
  pending: 0,
  rejected: 0,
  self_declared: 1,
  document_backed: 2,
  officially_verified: 3,
};

const isTemporaryType = (t: string | null) => t === "rahmenvertrag" || t === "einsatzvertrag";
/** Un contrato indefinido es un contrato de trabajo; uno de plazo fijo se registra como `arbeitsvertrag`. */
const isDirectContract = (d: DocumentRecord) => d.doc_type === "arbeitsvertrag" || d.doc_type === "unbefristet";
const proves = (d: DocumentRecord, type: Requirement) =>
  type === "arbeitsvertrag" ? isDirectContract(d) : d.doc_type === type;

/**
 * Modalidad de un empleador. Cualquier indicio de misión (aunque el documento esté pendiente) cuenta;
 * el empleo directo, en cambio, solo con un contrato que conste.
 */
function modalityOf(docs: readonly DocumentRecord[]): Modality {
  const temporary = docs.some((d) => isTemporaryType(d.doc_type) || isTemporaryType(d.contract_type) || !!d.target_company);
  const direct = docs.some((d) => isDirectContract(d) && LEVEL[d.verification_status] > 0);
  if (temporary && direct) return "mixed";
  return temporary ? "temporary" : direct ? "direct" : "unknown";
}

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

  const ofEmployer = (name: string | undefined) => input.documents.filter((d) => d.employer_name === name);
  const employers = confirmed.length
    ? confirmed.map((e) => byId.get(e.document_id)?.employer_name)
    : input.documents.map((d) => d.employer_name);
  const modalities = new Map([...new Set(employers)].map((name) => [name, modalityOf(ofEmployer(name))]));
  if (modalities.size === 0) modalities.set(undefined, "unknown");
  const required = ORDER.filter((type) => [...modalities.values()].some((m) => REQUIRED[m].includes(type)));

  const levels: [RequiredDocument, number][] = required.map((type) => {
    if (confirmed.length === 0) {
      return [type, best(input.documents.filter((d) => proves(d, type)).map((d) => LEVEL[d.verification_status]))];
    }
    const perEntry = confirmed.flatMap((e) => {
      const employer = byId.get(e.document_id)?.employer_name;
      if (!REQUIRED[modalities.get(employer)!].includes(type)) return [];
      const covering = ofEmployer(employer).filter(
        (d) => proves(d, type) && d.period_start <= e.accrual_start && d.period_end >= e.accrual_end,
      );
      return [best(covering.map((d) => LEVEL[d.verification_status]))];
    });
    return [type, Math.min(...perEntry)];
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
            evidence_status: missing.length >= required.length ? "FALTANTE" : "PARCIAL",
          } as const);

  const perEmployer = [...modalities]
    .flatMap(([employer_name, modality]) => (employer_name ? [{ employer_name, modality }] : []))
    .sort((a, b) => a.employer_name.localeCompare(b.employer_name, "de"));
  // con varios empleadores, una lista común de supuestos parecería contradictoria
  const several = perEmployer.length > 1;

  const { conclusion } = conclude(
    "alv.evidence",
    confirmed.flatMap((e) => [e.accrual_start, e.accrual_end]),
    {
      ...outcome,
      assumptions: [
        ...(several ? [] : [...new Set([...modalities.values()].flatMap((m) => ASSUMPTIONS[m]))]),
        "assumption.weakest_evidence_level",
      ],
    },
  );
  return {
    missing_documents: missing,
    needs_proof: needsProof,
    conclusion: several ? { ...conclusion, employer_modalities: perEmployer } : conclusion,
  };
}
