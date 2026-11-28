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

/** El mismo empleador escrito con otras mayúsculas, espacios o forma Unicode. */
export const employerKey = (name: string | undefined) =>
  name?.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("de-CH");

/** Orden de preferencia al cruzar: lo más específico primero. */
const CONTRACT_RANK: readonly DocumentRecord["doc_type"][] = ["einsatzvertrag", "rahmenvertrag", "unbefristet", "arbeitsvertrag"];
export const isContract = (d: Pick<DocumentRecord, "doc_type">) => CONTRACT_RANK.includes(d.doc_type);

export interface DocumentLink {
  document_id: string;
  contract_document_id: string;
}

/** Sin fecha final: sigue vigente. */
const OPEN = "9999-12-31";

const sameEmployer = (a: DocumentRecord, b: DocumentRecord) => employerKey(a.employer_name) === employerKey(b.employer_name);

/**
 * ¿Afecta esta carta a este contrato? Por defecto, a todos los del empleador ya empezados en la fecha
 * efectiva. Un vínculo solo desempata entre contratos INDEFINIDOS del mismo empleador y del mismo tipo;
 * cualquier otro vínculo se ignora, para que vincular o subir documentos nunca amplíe una cobertura.
 */
function closes(
  notice: DocumentRecord,
  contract: DocumentRecord,
  documents: readonly DocumentRecord[],
  links: readonly DocumentLink[],
): boolean {
  if (!sameEmployer(notice, contract) || contract.period_start > notice.period_end!) return false;
  const linked = new Set(links.filter((l) => l.document_id === notice.id).map((l) => l.contract_document_id));
  if (notice.contract_document_id) linked.add(notice.contract_document_id);
  const chosen = documents.filter(
    (d) => linked.has(d.id) && d.doc_type === contract.doc_type && d.period_end === null && sameEmployer(notice, d),
  );
  return chosen.length === 0 || chosen.some((d) => d.id === contract.id);
}

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * EARS-LEG-002 (T3.7): fin de vigencia, calculado al leer porque la evidencia está congelada. Es el más
 * temprano entre el propio, el de una Kündigung confirmada y, para una misión indefinida, la víspera de la
 * siguiente misión del mismo empleador. `null` = sigue abierto.
 */
export function effectiveEnd(
  contract: DocumentRecord,
  documents: readonly DocumentRecord[],
  links: readonly DocumentLink[] = [],
): string | null {
  const ends = contract.period_end === null ? [] : [contract.period_end];
  for (const n of documents) {
    if (
      n.doc_type === "termination_notice" &&
      LEVEL[n.verification_status] > 0 &&
      n.period_end !== null &&
      closes(n, contract, documents, links)
    ) {
      ends.push(n.period_end);
    }
  }
  if (contract.doc_type === "einsatzvertrag" && contract.period_end === null) {
    for (const d of documents) {
      if (
        d.doc_type === "einsatzvertrag" &&
        d.verification_status !== "rejected" &&
        sameEmployer(d, contract) &&
        d.period_start > contract.period_start
      ) {
        ends.push(dayBefore(d.period_start));
      }
    }
  }
  return ends.sort()[0] ?? null;
}

/** Un indefinido no acompaña a un documento de otra misión (empresa de destino o referencia distintas). */
function otherMission(contract: DocumentRecord, source: DocumentRecord | undefined): boolean {
  if (contract.period_end !== null || !source) return false;
  const differ = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && employerKey(a) !== employerKey(b);
  return differ(contract.target_company, source.target_company) || differ(contract.mission_reference, source.mission_reference);
}

/**
 * EARS-LEG-002: contratos que acompañan a un documento. Automático: confirmado, mismo empleador y periodo
 * solapado. Manual: vínculo del usuario. NO es prueba suficiente: eso lo decide `evaluateAlvEvidence`.
 */
export function matchContracts(
  source: DocumentRecord,
  documents: readonly DocumentRecord[],
  links: readonly DocumentLink[] = [],
): DocumentRecord[] {
  const manual = new Set(links.filter((l) => l.document_id === source.id).map((l) => l.contract_document_id));
  if (source.contract_document_id) manual.add(source.contract_document_id);
  return documents
    .filter(
      (d) =>
        d.id !== source.id &&
        isContract(d) &&
        d.verification_status !== "rejected" &&
        (manual.has(d.id) ||
          (LEVEL[d.verification_status] > 0 &&
            employerKey(d.employer_name) === employerKey(source.employer_name) &&
            !otherMission(d, source) &&
            d.period_start <= (source.period_end ?? OPEN) &&
            (effectiveEnd(d, documents, links) ?? OPEN) >= source.period_start)),
    )
    .sort(
      (a, b) =>
        CONTRACT_RANK.indexOf(a.doc_type) - CONTRACT_RANK.indexOf(b.doc_type) ||
        b.period_start.localeCompare(a.period_start) ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Modalidad de un empleador. Cualquier indicio de misión (aunque el documento esté pendiente) cuenta;
 * el empleo directo, en cambio, solo con un contrato que conste.
 */
function modalityOf(
  docs: readonly DocumentRecord[],
  all: readonly DocumentRecord[],
  links: readonly DocumentLink[],
): Modality {
  const missions = docs.filter((d) => d.doc_type === "einsatzvertrag" && LEVEL[d.verification_status] > 0);
  const until = (d: DocumentRecord) => effectiveEnd(d, all, links) ?? OPEN;
  // un "contrato de trabajo" con empresa de destino o simultáneo a una misión es el papeleo de esa misión
  const ofMission = (d: DocumentRecord) =>
    !!d.target_company || missions.some((m) => m.period_start <= until(d) && until(m) >= d.period_start);
  const temporary = docs.some((d) => isTemporaryType(d.doc_type) || isTemporaryType(d.contract_type) || !!d.target_company);
  const direct = docs.some((d) => isDirectContract(d) && LEVEL[d.verification_status] > 0 && !ofMission(d));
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
  links?: readonly DocumentLink[];
}): AlvEvidenceResult {
  const links = input.links ?? [];
  const covers = (d: DocumentRecord, from: string, to: string) =>
    d.period_start <= from && ((isContract(d) ? effectiveEnd(d, input.documents, links) : d.period_end) ?? OPEN) >= to;
  const byId = new Map(input.documents.map((d) => [d.id, d]));
  const confirmed = input.entries.filter((e) => e.status === "confirmed");
  const best = (levels: number[]) => Math.max(0, ...levels);

  const ofEmployer = (name: string | undefined) =>
    input.documents.filter((d) => employerKey(d.employer_name) === employerKey(name));
  const employers = confirmed.length
    ? confirmed.map((e) => byId.get(e.document_id)?.employer_name)
    : input.documents.map((d) => d.employer_name);
  // una entrada por empleador, con la primera grafía encontrada
  const names = new Map<string | undefined, string | undefined>();
  for (const name of employers) if (!names.has(employerKey(name))) names.set(employerKey(name), name);
  const modalities = new Map([...names.values()].map((name) => [name, modalityOf(ofEmployer(name), input.documents, links)]));
  if (modalities.size === 0) modalities.set(undefined, "unknown");
  const required = ORDER.filter((type) => [...modalities.values()].some((m) => REQUIRED[m].includes(type)));

  const levels: [RequiredDocument, number][] = required.map((type) => {
    if (confirmed.length === 0) {
      return [type, best(input.documents.filter((d) => proves(d, type)).map((d) => LEVEL[d.verification_status]))];
    }
    const perEntry = confirmed.flatMap((e) => {
      const employer = byId.get(e.document_id)?.employer_name;
      if (!REQUIRED[modalities.get(names.get(employerKey(employer)))!].includes(type)) return [];
      const covering = ofEmployer(employer).filter(
        (d) => proves(d, type) && covers(d, e.accrual_start, e.accrual_end) && !(isContract(d) && otherMission(d, byId.get(e.document_id))),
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
