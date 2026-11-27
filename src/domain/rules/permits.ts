import { assertIsoDate } from "../query";
import type { PermitProfile, RuleConclusion } from "../schemas";
import { conclude } from "./registry";

export interface PermitResult {
  findings: string[];
  required_documents: string[];
  conclusion: RuleConclusion;
}

/** EARS-LEG-003: la letra L/B/C por sí sola no determina nada. */
export function evaluatePermit(profile: PermitProfile, onDate: string): PermitResult {
  assertIsoDate(onDate);
  const third = profile.nationality_group === "THIRD_COUNTRY";
  const findings: string[] = [];
  const required: string[] = [];

  if (profile.valid_until === null) findings.push("permit.validity_unknown");
  else if (profile.valid_until < onDate) findings.push("permit.expired");
  if (profile.work_authorized === null) findings.push("permit.work_authorization_unknown");
  else if (!profile.work_authorized) findings.push("permit.work_not_authorized_on_record");
  if (profile.canton !== "BS") findings.push("permit.canton_out_of_scope");
  if (profile.employer_restriction) findings.push("permit.employer_restriction");
  if (!profile.back_side_verified) {
    required.push("permit_back_side");
    findings.push(third ? "permit.third_country_conditions_unknown" : "permit.back_side_unverified");
  }

  const { conclusion } = conclude(third ? "permit.third_country" : "permit.eu_efta", [onDate], {
    status: findings.length === 0 ? "ORIENTACION" : "PENDIENTE_VERIFICACION",
    message_key: findings.length === 0 ? "permit.data_consistent_authority_decides" : "permit.needs_verification",
    evidence_status: profile.back_side_verified ? "DOCUMENTADO" : "PARCIAL",
    assumptions: [`assumption.permit_${profile.permit_type}`, `assumption.nationality_${profile.nationality_group}`],
  });

  return { findings, required_documents: required, conclusion };
}
