import type { EvidenceStatus, RuleConclusion, RuleStatus } from "../schemas";

/**
 * Registro normativo versionado (datos, no lógica).
 * Enlaces ELI de Fedlex consultados el 2026-11-27. `legal_review_pending: false` lo fija el propietario
 * para las reglas cuyas fuentes revisó; no certifica la interpretación que hace el motor.
 * ATENCIÓN: `effective_from/to` es la ventana que cubre el MVP, NO una certificación de vigencia.
 */
export const SOURCES = {
  AVIG: { ref: "AVIG (SR 837.0)", url: "https://www.fedlex.admin.ch/eli/cc/1982/2184_2184_2184/de" },
  AVIV: { ref: "AVIV (SR 837.02)", url: "https://www.fedlex.admin.ch/eli/cc/1983/1205_1205_1205/de" },
  AIG: { ref: "AIG (SR 142.20)", url: "https://www.fedlex.admin.ch/eli/cc/2007/758/de" },
  /** Catalogada para KTG/UVG; ninguna regla la usa todavía. */
  UVG: { ref: "UVG (SR 832.20)", url: "https://www.fedlex.admin.ch/eli/cc/1982/1676_1676_1676/de" },
  FZA: { ref: "FZA (SR 0.142.112.681)", url: "https://www.fedlex.admin.ch/eli/cc/2002/243/de" },
} as const;

export type Source = (typeof SOURCES)[keyof typeof SOURCES];

export interface RuleVersion {
  rule_id: string;
  sources: readonly [Source, ...Source[]];
  source_ref: string;
  /** Fuente principal (la primera de `sources`). */
  source_url: string;
  effective_from: string;
  effective_to: string;
  last_consulted: string;
  legal_review_pending: boolean;
}

const version = (rule_id: string, legal_review_pending: boolean, ...sources: [Source, ...Source[]]): RuleVersion => ({
  rule_id,
  sources,
  source_ref: sources.map((s) => s.ref).join(", "),
  source_url: sources[0].url,
  effective_from: "2026-01-01",
  effective_to: "2026-12-31",
  last_consulted: "2026-11-27",
  legal_review_pending,
});

export const RULE_VERSIONS: readonly RuleVersion[] = [
  version("alv.evidence", false, SOURCES.AVIG, SOURCES.AVIV),
  // El FZA no entró en la revisión del propietario.
  version("permit.eu_efta", true, SOURCES.FZA, SOURCES.AIG),
  version("permit.third_country", false, SOURCES.AIG),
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
