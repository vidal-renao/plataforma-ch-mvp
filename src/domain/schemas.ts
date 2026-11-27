import { z } from "zod";

const id = z.string().min(1);
const text = z.string().trim().min(1);
const isoDate = z.iso.date();
const timestamp = z.iso.datetime({ offset: true });

/** Tres niveles de evidencia, más el estado inicial y el rechazo. */
export const VerificationStatusSchema = z.enum([
  "pending",
  "self_declared",
  "document_backed",
  "officially_verified",
  "rejected",
]);

export const DocumentSchema = z
  .strictObject({
    id,
    user_id: z.uuid(),
    source_type: z.enum(["pdf", "image", "email"]),
    storage_path: text,
    content_sha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional(),
    doc_type: z.enum([
      "rahmenvertrag",
      "einsatzvertrag",
      "unbefristet",
      "arbeitsvertrag",
      "lohnabrechnung",
      "arbeitgeberbescheinigung",
      "arztzeugnis",
      "otro",
    ]),
    employer_name: text,
    target_company: text.nullable(),
    mission_reference: text.nullable().optional(),
    contract_document_id: id.nullable().optional(),
    contract_type: z.enum(["rahmenvertrag", "einsatzvertrag", "unbefristet"]).nullable(),
    canton: z.string().regex(/^[A-Z]{2}$/),
    period_start: isoDate,
    period_end: isoDate,
    verification_status: VerificationStatusSchema,
    created_at: timestamp,
  })
  .refine((d) => d.period_start <= d.period_end, { path: ["period_end"], message: "period_end < period_start" })
  .refine((d) => d.verification_status !== "document_backed" || !!d.content_sha256, {
    path: ["content_sha256"],
    message: "document_backed requires content_sha256",
  });

export const LedgerEntrySchema = z
  .strictObject({
    id,
    user_id: z.uuid(),
    document_id: id,
    parent_entry_id: id.nullable(),
    entry_type: z.enum(["normalstunden", "krankentaggeld", "unfall_taggeld", "ferien", "lohn_basis"]),
    accrual_start: isoDate,
    accrual_end: isoDate,
    settlement_date: isoDate,
    quantity: z.number().finite(),
    unit: z.enum(["hours", "days", "chf"]),
    amount_chf: z.number().finite().nullable(),
    note: text.nullable().optional(),
    status: z.enum(["proposed", "confirmed"]),
    created_at: timestamp,
  })
  .refine((e) => e.accrual_start <= e.accrual_end, { path: ["accrual_end"], message: "accrual_end < accrual_start" })
  .refine((e) => e.quantity >= 0 || e.parent_entry_id !== null, { path: ["quantity"], message: "negative without original" })
  .refine(
    (e) => (e.entry_type !== "normalstunden" || e.unit === "hours") && (e.entry_type !== "lohn_basis" || e.unit === "chf"),
    { path: ["unit"], message: "unit not allowed for entry_type" },
  );

export const PermitProfileSchema = z.strictObject({
  id,
  user_id: z.uuid(),
  permit_type: z.enum(["L", "B", "C"]),
  nationality_group: z.enum(["EU_EFTA", "THIRD_COUNTRY"]),
  valid_until: isoDate.nullable(),
  canton: z.string().regex(/^[A-Z]{2}$/),
  work_authorized: z.boolean().nullable(),
  employer_restriction: text.nullable().optional(),
  back_side_verified: z.boolean(),
});

/** Ningún estado afirma un derecho: solo orientación, pendiente o indeterminado. */
export const RuleStatusSchema = z.enum(["ORIENTACION", "ORIENTACION_CONDICIONADA", "PENDIENTE_VERIFICACION", "INDETERMINADO"]);
export const EvidenceStatusSchema = z.enum(["DOCUMENTADO", "RESPALDADO_SIN_VERIFICAR", "PARCIAL", "FALTANTE"]);

export const RuleConclusionSchema = z.strictObject({
  rule_id: text,
  status: RuleStatusSchema,
  message_key: text,
  source_url: z.url({ protocol: /^https$/ }),
  effective_date: isoDate,
  last_consulted: isoDate,
  assumptions: z.array(text).min(1),
  evidence_status: EvidenceStatusSchema,
  legal_review_pending: z.boolean(),
  /** Solo cuando hay más de un empleador: qué modalidad se ha aplicado a cada uno. */
  employer_modalities: z
    .array(z.strictObject({ employer_name: text, modality: z.enum(["temporary", "direct", "mixed", "unknown"]) }))
    .min(2)
    .optional(),
});

export type DocumentRecord = z.infer<typeof DocumentSchema>;
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
export type PermitProfile = z.infer<typeof PermitProfileSchema>;
export type RuleConclusion = z.infer<typeof RuleConclusionSchema>;
export type RuleStatus = z.infer<typeof RuleStatusSchema>;
export type EvidenceStatus = z.infer<typeof EvidenceStatusSchema>;
