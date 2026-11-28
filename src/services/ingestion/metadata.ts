import { z } from "zod";
import { DocumentSchema, OPEN_ENDABLE_TYPES } from "@/domain/schemas";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), schema.nullable());
const CONTRACTS = ["rahmenvertrag", "einsatzvertrag", "unbefristet"] as const;

/** Solo lo que el usuario puede declarar. Ruta, hash y estado los decide el servidor. */
export const DocumentMetadataSchema = z
  .strictObject({
    doc_type: DocumentSchema.shape.doc_type,
    employer_name: z.string().trim().min(1).max(200),
    target_company: optional(z.string().trim().min(1).max(200)),
    mission_reference: optional(z.string().trim().min(1).max(100)),
    contract_document_id: optional(z.uuid()),
    canton: z.string().regex(/^[A-Z]{2}$/),
    period_start: z.iso.date(),
    period_end: optional(z.iso.date()),
    /** Casilla "Contrato indefinido (unbefristet)". */
    open_ended: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()),
    employer_address: optional(z.string().trim().min(1).max(300)),
  })
  .refine((d) => !d.open_ended || OPEN_ENDABLE_TYPES.includes(d.doc_type), { path: ["open_ended"], message: "not a contract" })
  .refine((d) => d.open_ended || d.period_end !== null, { path: ["period_end"], message: "period_end required" })
  .refine((d) => d.open_ended || d.period_end === null || d.period_start <= d.period_end, {
    path: ["period_end"],
    message: "period_end < period_start",
  })
  .transform((d) => ({
    ...d,
    period_end: d.open_ended ? null : d.period_end,
    contract_type: CONTRACTS.find((c) => c === d.doc_type) ?? null,
  }));
export type DocumentMetadata = z.infer<typeof DocumentMetadataSchema>;
