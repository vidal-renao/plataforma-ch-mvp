import type { EvidenceStatus, RuleConclusion, RuleStatus } from "../schemas";

/**
 * Registro normativo versionado (datos, no lógica).
 * ATENCIÓN: `effective_from/to` es la ventana que cubre el MVP, NO una certificación de vigencia.
 * Ningún texto oficial se ha revisado jurídicamente: `legal_review_pending` es true (Gate 0).
 */
export interface RuleVersion {
  rule_id: string;
  source_ref: string;
  source_url: string;
  effective_from: string;
  effective_to: string;
  last_consulted: string;
  legal_review_pending: boolean;
}

const version = (rule_id: string, source_ref: string): RuleVersion => ({
  rule_id,
  source_ref,
  source_url: "https://www.fedlex.admin.ch/",
  effective_from: "2026-01-01",
  effective_to: "2026-12-31",
  last_consulted: "2026-11-27",
  legal_review_pending: true,
});

export const RULE_VERSIONS: readonly RuleVersion[] = [
  version("alv.evidence", "AVIG (SR 837.0), AVIV (SR 837.02)"),
  version("permit.eu_efta", "FZA (SR 0.142.112.681), AIG (SR 142.20)"),
  version("permit.third_country", "AIG (SR 142.20)"),
];

export function findRuleVersion(ruleId: string, date: string): RuleVersion | undefined {
  return RULE_VERSIONS.find((v) => v.rule_id === ruleId && v.effective_from <= date && date <= v.effective_to);
}

interface ConclusionInput {
  status: RuleStatus;
  message_key: string;
  evidence_status: EvidenceStatus;
  assumptions: string[];
}

/**
 * EARS-LEG-004 / 005: única fábrica de conclusiones. Si alguna fecha del evento queda fuera
 * de cobertura, la conclusión se degrada a INDETERMINADO sea cual sea la propuesta.
 */
export function conclude(
  ruleId: string,
  eventDates: readonly string[],
  input: ConclusionInput,
): { covered: boolean; conclusion: RuleConclusion } {
  const fallback = RULE_VERSIONS.filter((v) => v.rule_id === ruleId).at(-1);
  if (!fallback) throw new Error(`unknown rule: ${ruleId}`);
  const versions = eventDates.map((d) => findRuleVersion(ruleId, d));
  // Sin fecha de evento no puede afirmarse cobertura para una conclusión orientativa.
  const covered = versions.every((v) => v !== undefined) && (eventDates.length > 0 || input.status === "PENDIENTE_VERIFICACION");
  const used = versions[0] ?? fallback;
  return {
    covered,
    conclusion: {
      rule_id: ruleId,
      status: covered ? input.status : "INDETERMINADO",
      message_key: covered ? input.message_key : "norm.no_coverage",
      source_url: used.source_url,
      effective_date: used.effective_from,
      last_consulted: used.last_consulted,
      assumptions: [`source:${used.source_ref}`, "assumption.coverage_window_unreviewed", ...input.assumptions],
      evidence_status: input.evidence_status,
      legal_review_pending: used.legal_review_pending,
    },
  };
}
