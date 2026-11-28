import { z } from "zod";
import { assertIsoDate } from "./query";
import { evaluateAlvEvidence, type DocumentLink } from "./rules/contract-gate";
import { evaluatePermit } from "./rules/permits";
import { findRuleVersion, RULE_VERSIONS } from "./rules/registry";
import { RuleConclusionSchema, type DocumentRecord, type LedgerEntry, type PermitProfile } from "./schemas";

/** EARS-DOC-003: cuatro entidades separadas; ningún campo libre que las mezcle. */
export const GuidanceSchema = z.strictObject({
  verified_facts: z.array(
    z.strictObject({
      document_id: z.string(),
      doc_type: z.string(),
      employer_name: z.string(),
      period_start: z.iso.date(),
      period_end: z.iso.date().nullable(),
    }),
  ),
  interpretation: z.array(RuleConclusionSchema),
  pending_requirements: z.array(z.string()),
  official: z.strictObject({
    resolutions: z.array(
      z.strictObject({ authority: z.string(), reference: z.string(), date: z.iso.date(), document_id: z.string() }),
    ),
    references: z.array(
      z.strictObject({ source_ref: z.string(), source_url: z.url(), consulted_on: z.iso.date() }),
    ),
  }),
});
export type Guidance = z.infer<typeof GuidanceSchema>;

const uniqueByUrl = <T extends { source_url: string }>(items: T[]): T[] => [
  ...new Map(items.map((item) => [item.source_url, item])).values(),
];

export function buildGuidance(
  data: {
    documents: readonly DocumentRecord[];
    entries: readonly LedgerEntry[];
    permit: PermitProfile | null;
    links?: readonly DocumentLink[];
  },
  onDate: string,
): Guidance {
  assertIsoDate(onDate);
  const alv = evaluateAlvEvidence(data);
  const permit = data.permit ? evaluatePermit(data.permit, onDate) : null;
  const conclusions = [alv.conclusion, ...(permit ? [permit.conclusion] : [])];

  return GuidanceSchema.parse({
    verified_facts: data.documents
      .filter((d) => d.verification_status === "officially_verified")
      .map((d) => ({
        document_id: d.id,
        doc_type: d.doc_type,
        employer_name: d.employer_name,
        period_start: d.period_start,
        period_end: d.period_end,
      })),
    interpretation: conclusions,
    pending_requirements: [
      ...new Set([
        ...alv.missing_documents,
        ...alv.needs_proof.map((type) => `proof.${type}`),
        ...(data.documents.some((d) => d.verification_status === "document_backed") ? ["official_verification"] : []),
        ...(permit ? [...permit.required_documents, ...permit.findings] : ["permit_profile_missing"]),
      ]),
    ],
    official: {
      // El MVP no ingiere resoluciones de autoridades: nunca se fabrican.
      resolutions: [],
      references: uniqueByUrl(conclusions.flatMap((c) => {
        const version = findRuleVersion(c.rule_id, c.effective_date) ?? RULE_VERSIONS.find((v) => v.rule_id === c.rule_id)!;
        return version.sources.map((s) => ({ source_ref: s.ref, source_url: s.url, consulted_on: c.last_consulted }));
      })),
    },
  });
}
